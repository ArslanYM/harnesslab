// One complete run: fresh copy → agent → grade → contamination check → cost → RunRecord.
import { createHash } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { HarnessConfig, ModelClient, ModelSpec, RunOutcome, RunRecord, TaskSpec } from '../types.ts';
import { runAgent } from '../agent/loop.ts';
import { toolsFor, capOutput } from '../agent/tools/index.ts';
import { createClient } from '../providers/client.ts';
import { callCost, costOf, CATALOG_SOURCE } from '../providers/pricing.ts';
import { Tracer, readTrace } from '../trace/tracer.ts';
import { grade, prepareRunDir } from '../tasks/tasks.ts';
import { runCommand } from '../util/exec.ts';
import { contaminationMarkers, isContaminated } from './contamination.ts';

export const VISIBLE_TEST_TIMEOUT_MS = 60_000;

export interface RunOneOptions {
  task: TaskSpec;
  model: ModelSpec;
  config: HarnessConfig;
  apiKey: string;
  /** Other keys loaded in this process: redacted from the trace as well. */
  secrets?: string[];
  benchId: string;
  trial: number;
  tracesDir: string;
  tasksRoot: string;
  /** Inject a client (tests, fake models). Default: the model's own transport. */
  client?: ModelClient;
  /** Live trace events (CLI step log). */
  onEvent?: (e: Record<string, unknown>) => void;
  /** Test hook: learn the temp run dir. */
  onRunDir?: (dir: string) => void;
}

/**
 * A model label as part of a file name: "/" → "+", ":" → "=", anything else unusual is %-encoded (so two labels
 * can't share a trace file). Very long ids are cut and marked with a hash.
 */
export function fileSafe(label: string): string {
  const safe = label.replace(/[^A-Za-z0-9._-]/g, c => (c === '/' ? '+' : c === ':' ? '=' : encodeURIComponent(c)));
  return safe.length <= 80 ? safe : `${safe.slice(0, 68)}~${createHash('sha256').update(label).digest('hex').slice(0, 8)}`;
}

export function runIdFor(taskId: string, model: string, config: string, trial: number): string {
  return `${taskId}__${fileSafe(model)}__${config}__t${trial}`;
}

export async function runOne(o: RunOneOptions): Promise<RunRecord> {
  const runId = runIdFor(o.task.id, o.model.label, o.config.name, o.trial);
  const traceFile = join(o.tracesDir, `${runId}.jsonl`);
  if (existsSync(traceFile)) rmSync(traceFile); // a re-run replaces a half-written trace
  const tracer = new Tracer(traceFile, [o.apiKey, ...(o.secrets ?? [])], o.onEvent);
  const client = o.client ?? createClient(o.model, o.apiKey);
  // Price each call as it happens: tiers go by one request's prompt length, and cache writes aren't summed by the loop.
  let metered = 0, cacheWrites = 0;
  const meter: ModelClient = {
    async chat(req) {
      const reply = await client.chat(req);
      metered += callCost(reply.usage, o.model);
      cacheWrites += reply.usage.cacheWriteTokens ?? 0;
      return reply;
    },
  };
  const runDir = await prepareRunDir(o.task);
  o.onRunDir?.(runDir);
  tracer.event('run_start', { runId, taskId: o.task.id, model: o.model.label, config: o.config, trial: o.trial });

  const started = Date.now();
  let outcome: RunOutcome;
  let crashed = false;
  try {
    outcome = await runAgent({
      task: o.task, runDir, config: o.config, model: meter, tools: toolsFor(o.config), tracer, tasksRoot: o.tasksRoot,
      runVisibleTests: async () => {
        const r = await runCommand(o.task.visibleTestCmd, runDir, VISIBLE_TEST_TIMEOUT_MS);
        return capOutput(`${r.timedOut ? 'TIMED OUT' : `exit code: ${r.code}`}\n${r.output}`);
      },
    });
  } catch (e) {
    // runAgent should never throw — but a benchmark must survive it if it does.
    tracer.event('agent_crash', { message: (e as Error).message });
    crashed = true;
    outcome = { stopReason: 'error', steps: 0, usage: { promptTokens: 0, cachedPromptTokens: 0, completionTokens: 0 }, editsViaTool: 0, editsViaBash: 0 };
  }
  const wallMs = Date.now() - started;

  // Grading, the contamination check and cleanup must always happen: a crash here must not hide cost or leak temp dirs.
  let passed = false, contaminated = false, gradeOutput = '';
  try {
    const graded = await grade(o.task, runDir);
    gradeOutput = graded.output;
    contaminated = isContaminated(readTrace(traceFile), contaminationMarkers(o.tasksRoot, o.task.id));
    passed = graded.passed && !contaminated;
  } catch (e) {
    gradeOutput = `grading crashed: ${(e as Error).message}`;
  } finally {
    rmSync(runDir, { recursive: true, force: true });
  }
  const usage = cacheWrites ? { ...outcome.usage, cacheWriteTokens: cacheWrites } : outcome.usage;
  // Flat prices are computed from the summed usage, as before. A crashed loop loses its sum, not the meter.
  const perCall = crashed || !!o.model.price.tiers || !!o.model.priceSource?.startsWith(CATALOG_SOURCE);
  const costUsd = perCall ? metered : costOf(usage, o.model.price);
  tracer.event('run_end', { runId, passed, contaminated, stopReason: outcome.stopReason, steps: outcome.steps, usage, costUsd, wallMs, gradeOutput: capOutput(gradeOutput) });

  return {
    benchId: o.benchId, runId, taskId: o.task.id, model: o.model.label, config: o.config.name, trial: o.trial,
    passed, contaminated, stopReason: outcome.stopReason, steps: outcome.steps, usage, costUsd, wallMs,
    editsViaTool: outcome.editsViaTool, editsViaBash: outcome.editsViaBash,
  };
}
