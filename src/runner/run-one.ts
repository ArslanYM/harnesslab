// One complete run: fresh copy → agent → grade → contamination check → cost → RunRecord.
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { HarnessConfig, ModelClient, ModelSpec, RunOutcome, RunRecord, TaskSpec } from '../types.ts';
import { runAgent } from '../agent/loop.ts';
import { toolsFor, capOutput } from '../agent/tools/index.ts';
import { createModelClient, costOf } from '../model.ts';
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
  benchId: string;
  trial: number;
  tracesDir: string;
  tasksRoot: string;
  /** Inject a client (tests, fake models). Default: a real OpenAI-compatible client. */
  client?: ModelClient;
  /** Live trace events (CLI step log). */
  onEvent?: (e: Record<string, unknown>) => void;
  /** Test hook: learn the temp run dir. */
  onRunDir?: (dir: string) => void;
}

export function runIdFor(taskId: string, model: string, config: string, trial: number): string {
  return `${taskId}__${model}__${config}__t${trial}`;
}

export async function runOne(o: RunOneOptions): Promise<RunRecord> {
  const runId = runIdFor(o.task.id, o.model.label, o.config.name, o.trial);
  const traceFile = join(o.tracesDir, `${runId}.jsonl`);
  if (existsSync(traceFile)) rmSync(traceFile); // a re-run replaces a half-written trace
  const tracer = new Tracer(traceFile, [o.apiKey], o.onEvent);
  const client = o.client ?? createModelClient(o.model, o.apiKey);
  const runDir = await prepareRunDir(o.task);
  o.onRunDir?.(runDir);
  tracer.event('run_start', { runId, taskId: o.task.id, model: o.model.label, config: o.config, trial: o.trial });

  const started = Date.now();
  let outcome: RunOutcome;
  try {
    outcome = await runAgent({
      task: o.task, runDir, config: o.config, model: client, tools: toolsFor(o.config), tracer, tasksRoot: o.tasksRoot,
      runVisibleTests: async () => {
        const r = await runCommand(o.task.visibleTestCmd, runDir, VISIBLE_TEST_TIMEOUT_MS);
        return capOutput(`${r.timedOut ? 'TIMED OUT' : `exit code: ${r.code}`}\n${r.output}`);
      },
    });
  } catch (e) {
    // runAgent should never throw — but a benchmark must survive it if it does.
    tracer.event('agent_crash', { message: (e as Error).message });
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
  const costUsd = costOf(outcome.usage, o.model.price);
  tracer.event('run_end', { runId, passed, contaminated, stopReason: outcome.stopReason, steps: outcome.steps, usage: outcome.usage, costUsd, wallMs, gradeOutput: capOutput(gradeOutput) });

  return {
    benchId: o.benchId, runId, taskId: o.task.id, model: o.model.label, config: o.config.name, trial: o.trial,
    passed, contaminated, stopReason: outcome.stopReason, steps: outcome.steps, usage: outcome.usage, costUsd, wallMs,
    editsViaTool: outcome.editsViaTool, editsViaBash: outcome.editsViaBash,
  };
}
