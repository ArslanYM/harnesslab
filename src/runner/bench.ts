// The bench: run every task × model × config × trial, within a budget, resumably.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { HarnessConfig, ModelSpec, RunRecord, TaskSpec } from '../types.ts';
import { costOf } from '../model.ts';
import { runOne, runIdFor, type RunOneOptions } from './run-one.ts';

export interface Cell { taskId: string; model: string; config: string; trial: number }

export class BudgetError extends Error {
  constructor(readonly estimateUsd: number, readonly maxUsd: number) {
    super(`estimated cost $${estimateUsd.toFixed(2)} exceeds --max-usd $${maxUsd.toFixed(2)}. Lower k, use fewer models/configs, or raise --max-usd.`);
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
  const thinking = (m.extraBody?.thinking as { type?: string } | undefined)?.type;
  return thinking !== 'disabled';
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
    total += costOf({ promptTokens: perRun.prompt, cachedPromptTokens: Math.round(perRun.prompt * perRun.cachedShare), completionTokens: completion }, m.price);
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
  apiKey: string;
  tasksRoot: string;
  /** Inject for tests. Default: the real runOne. */
  runOneFn?: (o: RunOneOptions) => Promise<RunRecord>;
  onProgress?: (p: BenchProgress) => void;
  /** Called once with the plan before anything runs. */
  onPlan?: (p: { cells: number; todo: number; estimateUsd: number }) => void;
}

export function readResults(file: string): RunRecord[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l) as RunRecord);
}

const key = (c: { taskId: string; model: string; config: string; trial: number }) => `${c.taskId}|${c.model}|${c.config}|${c.trial}`;

export async function runBench(o: BenchOptions): Promise<RunRecord[]> {
  const dir = join(o.runsDir, o.benchId);
  const resultsFile = join(dir, 'results.jsonl');
  const existing = readResults(resultsFile);
  const done = new Set(existing.map(key));
  const cells = planMatrix(o.tasks, o.models, o.configs, o.k);
  const todo = cells.filter(c => !done.has(key(c)));
  const estimateUsd = estimateCost(todo, o.models);
  o.onPlan?.({ cells: cells.length, todo: todo.length, estimateUsd });

  if (o.dryRun) return [];
  if (estimateUsd > o.maxUsd) throw new BudgetError(estimateUsd, o.maxUsd);

  mkdirSync(join(dir, 'traces'), { recursive: true });
  writeFileSync(join(dir, 'bench.json'), JSON.stringify({ benchId: o.benchId, k: o.k, models: o.models.map(m => m.label), configs: o.configs.map(c => c.name), tasks: o.tasks.map(t => t.id) }, null, 2));

  const runOneFn = o.runOneFn ?? runOne;
  const byTask = new Map(o.tasks.map(t => [t.id, t]));
  const byModel = new Map(o.models.map(m => [m.label, m]));
  const byConfig = new Map(o.configs.map(c => [c.name, c]));
  const records: RunRecord[] = [...existing.filter(r => cells.some(c => key(c) === key(r)))];
  let spentUsd = 0;
  let finished = 0;
  const startedAt = Date.now();

  // A hand-written promise pool: N workers pull the next cell in order (keeps dispatch task-major).
  let next = 0;
  async function worker(): Promise<void> {
    while (next < todo.length) {
      if (spentUsd >= o.maxUsd) return; // hard stop: actual spend reached the budget
      const cell = todo[next++]!;
      const task = byTask.get(cell.taskId)!, model = byModel.get(cell.model)!, config = byConfig.get(cell.config)!;
      let rec: RunRecord;
      try {
        rec = await runOneFn({ task, model, config, apiKey: o.apiKey, benchId: o.benchId, trial: cell.trial, tracesDir: join(dir, 'traces'), tasksRoot: o.tasksRoot });
      } catch (e) {
        rec = {
          benchId: o.benchId, runId: runIdFor(cell.taskId, cell.model, cell.config, cell.trial), taskId: cell.taskId, model: cell.model,
          config: cell.config, trial: cell.trial, passed: false, contaminated: false, stopReason: 'error', steps: 0,
          usage: { promptTokens: 0, cachedPromptTokens: 0, completionTokens: 0 }, costUsd: 0, wallMs: 0, editsViaTool: 0, editsViaBash: 0,
        };
        void e;
      }
      appendFileSync(resultsFile, JSON.stringify(rec) + '\n');
      records.push(rec);
      spentUsd += rec.costUsd;
      finished++;
      o.onProgress?.({ done: finished, total: todo.length, spentUsd, estimateUsd, last: rec, startedAt });
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, o.concurrency) }, worker));
  return records;
}
