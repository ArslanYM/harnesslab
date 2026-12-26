// The bench: run every task × model × config × trial, within a budget, resumably.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { HarnessConfig, ModelSpec, RunRecord, TaskSpec } from '../types.ts';
import { costOf } from '../providers/pricing.ts';
import { redactSecrets } from '../trace/tracer.ts';
import { changedFields, pinPrice, recordedSpec, toStored, type StoredModel } from './manifest.ts';
import { runOne, runIdFor, type RunOneOptions } from './run-one.ts';

export interface Cell { taskId: string; model: string; config: string; trial: number }

export class BudgetError extends Error {
  constructor(readonly estimateUsd: number, readonly maxUsd: number, readonly spentUsd = 0) {
    super(`${spentUsd > 0 ? `already spent $${spentUsd.toFixed(2)} + ` : ''}estimated $${estimateUsd.toFixed(2)} exceeds --max-usd $${maxUsd.toFixed(2)}. Lower k, use fewer models/configs, or raise --max-usd.`);
    this.name = 'BudgetError';
  }
}

/** Task-major: every config × model × trial of task 1 before task 2. A budget stop leaves complete tasks, not a lopsided table. */
export function planMatrix(tasks: TaskSpec[], models: ModelSpec[], configs: HarnessConfig[], k: number): Cell[] {
  const cells: Cell[] = [];
  for (const t of tasks) for (const m of models) for (const c of configs) for (let trial = 0; trial < k; trial++) {
    cells.push({ taskId: t.id, model: m.label, config: c.name, trial });
  }
  return cells;
}

export function isThinking(m: ModelSpec): boolean {
  if (m.quirks?.thinking !== undefined) return m.quirks.thinking;
  const body = m.extraBody ?? {};
  // The off switches of DeepSeek/Claude/GLM, Qwen, and OpenAI-style APIs. Unknown means yes: estimates err high.
  return (body.thinking as { type?: string } | undefined)?.type !== 'disabled'
    && body.enable_thinking !== false && body.reasoning_effort !== 'none';
}

export interface PerRunEstimate { prompt: number; cachedShare: number; completion: number; reasonerCompletionMultiplier: number }
/** Rough per-run token profile, from the first real run (17 steps ≈ 83k tokens). Errs high. */
export const DEFAULT_PER_RUN: PerRunEstimate = { prompt: 80_000, cachedShare: 0.8, completion: 4_000, reasonerCompletionMultiplier: 3 };

export function estimateCost(cells: Cell[], models: ModelSpec[], perRun: PerRunEstimate = DEFAULT_PER_RUN): number {
  let total = 0;
  for (const cell of cells) {
    const m = models.find(x => x.label === cell.model);
    if (!m) continue;
    const completion = perRun.completion * (isThinking(m) ? perRun.reasonerCompletionMultiplier : 1);
    const cached = Math.round(perRun.prompt * perRun.cachedShare);
    total += costOf({
      promptTokens: perRun.prompt, cachedPromptTokens: cached, completionTokens: completion,
      // Where cache writes cost extra, assume every uncached token is written.
      ...(m.price.cacheWrite !== undefined && { cacheWriteTokens: perRun.prompt - cached }),
      // A run is many short calls, so its total must not push it into a long-prompt tier.
    }, { ...m.price, tiers: undefined });
  }
  return total;
}

export interface BenchProgress { done: number; total: number; spentUsd: number; estimateUsd: number; last?: RunRecord; startedAt: number }

export interface BenchOptions {
  benchId: string;
  runsDir: string;
  tasks: TaskSpec[];
  models: ModelSpec[];
  configs: HarnessConfig[];
  k: number;
  concurrency: number;
  maxUsd: number;
  dryRun: boolean;
  /** The key for every model, unless keyFor is given. */
  apiKey?: string;
  keyFor?: (model: ModelSpec) => string;
  /** Every loaded key, for redacting traces and bench.json. */
  secrets?: string[];
  tasksRoot: string;
  /** Inject for tests. Default: the real runOne. */
  runOneFn?: (o: RunOneOptions) => Promise<RunRecord>;
  onProgress?: (p: BenchProgress) => void;
  /** Called once with the plan before anything runs. */
  onPlan?: (p: { cells: number; todo: number; estimateUsd: number; spentUsd: number }) => void;
  /** Called if the bench stops early: 'budget' (spend would pass --max-usd) or 'errors' (infrastructure errors in a row). */
  onStop?: (reason: 'budget' | 'errors') => void;
}

/** Consecutive error runs after which the bench gives up (bad key, outage, …). */
export const MAX_ERROR_STREAK = 5;

/** Reads results.jsonl. A torn line (the process died mid-write) is skipped, not fatal. */
export function readResults(file: string): RunRecord[] {
  if (!existsSync(file)) return [];
  const out: RunRecord[] = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line) as RunRecord); } catch { /* torn line */ }
  }
  return out;
}

const key = (c: { taskId: string; model: string; config: string; trial: number }) => `${c.taskId}|${c.model}|${c.config}|${c.trial}`;

/** One record per cell: the latest line wins, so a retried error run supersedes the error. */
export function latestPerCell(records: RunRecord[]): RunRecord[] {
  const m = new Map<string, RunRecord>();
  for (const r of records) m.set(key(r), r);
  return [...m.values()];
}

export interface BenchMeta {
  benchId: string; k: number; models: string[]; configs: string[]; tasks: string[];
  /** label → what it ran on. Absent in benches from before 1.2. */
  specs?: Record<string, StoredModel>;
}

export function readMeta(dir: string): BenchMeta | undefined {
  const file = join(dir, 'bench.json');
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as BenchMeta : undefined;
}

/** Keep only records that belong to the bench's matrix (models × configs × tasks × trials < k). */
export function inMatrix(records: RunRecord[], meta: Pick<BenchMeta, 'k' | 'models' | 'configs' | 'tasks'>): RunRecord[] {
  const ms = new Set(meta.models), cs = new Set(meta.configs), ts = new Set(meta.tasks);
  return records.filter(r => ms.has(r.model) && cs.has(r.config) && ts.has(r.taskId) && r.trial < meta.k);
}

const sameMatrix = (a: BenchMeta, b: BenchMeta) =>
  a.k === b.k && JSON.stringify([a.models, a.configs, a.tasks]) === JSON.stringify([b.models, b.configs, b.tasks]);

export async function runBench(o: BenchOptions): Promise<RunRecord[]> {
  const dir = join(o.runsDir, o.benchId);
  const resultsFile = join(dir, 'results.jsonl');
  const metaFile = join(dir, 'bench.json');
  const meta: BenchMeta = { benchId: o.benchId, k: o.k, models: o.models.map(m => m.label), configs: o.configs.map(c => c.name), tasks: o.tasks.map(t => t.id) };
  const old = readMeta(dir);
  if (old && !sameMatrix(old, meta)) {
    throw new Error(`bench "${o.benchId}" already exists with different settings (k=${old.k}; models ${old.models.join(',')}; configs ${old.configs.join(',')}; ${old.tasks.length} tasks). Use a new --bench-id, or repeat the original settings to resume.`);
  }
  const models = o.models.map(m => {
    const recorded = recordedSpec(old?.specs, m.label);
    if (!recorded) return m;
    const changed = changedFields(recorded, m);
    if (changed.length) throw new Error(`bench "${o.benchId}": model "${m.label}" has changed since it started (${changed.join(', ')}). Use a new --bench-id, or restore the original entry to resume.`);
    return pinPrice(m, recorded);
  });
  meta.specs = Object.fromEntries(models.map(m => [m.label, recordedSpec(old?.specs, m.label) ?? toStored(m)]));
  const allLines = readResults(resultsFile);
  const existing = inMatrix(latestPerCell(allLines), meta);
  // Error runs (bad key, outage, crash) are kept in the file but retried: they say nothing about the model.
  const done = new Set(existing.filter(r => r.stopReason !== 'error').map(key));
  const cells = planMatrix(o.tasks, models, o.configs, o.k);
  const todo = cells.filter(c => !done.has(key(c)));
  const estimateUsd = estimateCost(todo, models);
  // Everything already paid for counts against the budget, including the error runs being retried.
  let spentUsd = allLines.reduce((s, r) => s + r.costUsd, 0);
  o.onPlan?.({ cells: cells.length, todo: todo.length, estimateUsd, spentUsd });

  if (o.dryRun) return [];
  if (todo.length && spentUsd + estimateUsd > o.maxUsd) throw new BudgetError(estimateUsd, o.maxUsd, spentUsd);

  mkdirSync(join(dir, 'traces'), { recursive: true });
  // Specs hold no key; this is the net under that. (Short strings are not keys, and would chew up the JSON.)
  writeFileSync(metaFile, redactSecrets(JSON.stringify(meta, null, 2), [o.apiKey ?? '', ...(o.secrets ?? [])].filter(s => s.length >= 8)));

  const runOneFn = o.runOneFn ?? runOne;
  const byTask = new Map(o.tasks.map(t => [t.id, t]));
  const byModel = new Map(models.map(m => [m.label, m]));
  const byConfig = new Map(o.configs.map(c => [c.name, c]));
  const results = new Map(existing.filter(r => done.has(key(r))).map(r => [key(r), r]));
  const perRunEstimate = todo.length ? estimateUsd / todo.length : 0;
  let inFlight = 0, finished = 0, errorStreak = 0;
  let stopped: 'budget' | 'errors' | undefined;
  const startedAt = Date.now();

  // A hand-written promise pool: N workers pull the next cell in order (keeps dispatch task-major).
  // Slow start: the other workers wait until the first NON-ERROR run finishes, so the guard knows a real
  // per-run cost (an error run costs ~$0 and would make the guard think runs are free).
  let next = 0, okSpend = 0, okFinished = 0;
  const history = existing.filter(r => r.stopReason !== 'error');
  const historicalPerRun = history.length ? history.reduce((x, r) => x + r.costUsd, 0) / history.length : 0;
  let releaseOthers!: () => void;
  const firstRunDone = new Promise<void>(r => { releaseOthers = r; });
  async function worker(index: number): Promise<void> {
    if (index > 0) await firstRunDone;
    while (next < todo.length && !stopped) {
      // Budget guard: spent so far + runs in flight + this one must fit. Cost only arrives when a run ends,
      // so in-flight runs are reserved at max(estimate, average real cost so far).
      const perRun = Math.max(perRunEstimate, historicalPerRun, okFinished ? okSpend / okFinished : 0);
      if (spentUsd >= o.maxUsd || spentUsd + (inFlight + 1) * perRun > o.maxUsd + 1e-9) { stopped = 'budget'; break; }
      const cell = todo[next++]!;
      const task = byTask.get(cell.taskId)!, model = byModel.get(cell.model)!, config = byConfig.get(cell.config)!;
      inFlight++;
      let rec: RunRecord;
      try {
        rec = await runOneFn({ task, model, config, apiKey: o.keyFor?.(model) ?? o.apiKey ?? '', secrets: o.secrets, benchId: o.benchId, trial: cell.trial, tracesDir: join(dir, 'traces'), tasksRoot: o.tasksRoot });
      } catch {
        rec = {
          benchId: o.benchId, runId: runIdFor(cell.taskId, cell.model, cell.config, cell.trial), taskId: cell.taskId, model: cell.model,
          config: cell.config, trial: cell.trial, passed: false, contaminated: false, stopReason: 'error', steps: 0,
          usage: { promptTokens: 0, cachedPromptTokens: 0, completionTokens: 0 }, costUsd: 0, wallMs: 0, editsViaTool: 0, editsViaBash: 0,
        };
      } finally {
        inFlight--;
      }
      appendFileSync(resultsFile, JSON.stringify(rec) + '\n');
      results.set(key(rec), rec);
      spentUsd += rec.costUsd;
      finished++;
      errorStreak = rec.stopReason === 'error' ? errorStreak + 1 : 0;
      if (rec.stopReason !== 'error') { okSpend += rec.costUsd; okFinished++; releaseOthers(); }
      if (errorStreak >= MAX_ERROR_STREAK) stopped = 'errors';
      o.onProgress?.({ done: finished, total: todo.length, spentUsd, estimateUsd, last: rec, startedAt });
    }
    releaseOthers(); // worker 0 is done (or stopped): never leave the others waiting
  }
  await Promise.all(Array.from({ length: Math.max(1, o.concurrency) }, (_, i) => worker(i)));
  if (stopped) o.onStop?.(stopped);
  return [...results.values()];
}
