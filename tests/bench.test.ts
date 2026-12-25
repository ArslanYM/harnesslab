import { describe, it, expect } from 'vitest';
import { mkdtempSync, existsSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { planMatrix, estimateCost, runBench, BudgetError, isThinking } from '../src/runner/bench.ts';
import { DEFAULT_CONFIGS, MODELS } from '../harnesslab.config.ts';
import type { RunRecord, TaskSpec } from '../src/types.ts';

const task = (id: string): TaskSpec => ({ id, category: 'bug', prompt: '', visibleTestCmd: '', hiddenTestCmd: '', dir: '' });
const tasks = [task('a'), task('b')];
const models = [MODELS[0]!];
const configs = DEFAULT_CONFIGS.slice(0, 2);

function fakeRunOne(opts: { inFlight?: { now: number; max: number }; delayMs?: number } = {}) {
  const calls: string[] = [];
  const fn = async (o: any): Promise<RunRecord> => {
    calls.push(`${o.task.id}/${o.model.label}/${o.config.name}/${o.trial}`);
    if (opts.inFlight) { opts.inFlight.now++; opts.inFlight.max = Math.max(opts.inFlight.max, opts.inFlight.now); }
    await new Promise(r => setTimeout(r, opts.delayMs ?? 1));
    if (opts.inFlight) opts.inFlight.now--;
    return {
      benchId: o.benchId, runId: `${o.task.id}__${o.model.label}__${o.config.name}__t${o.trial}`, taskId: o.task.id, model: o.model.label,
      config: o.config.name, trial: o.trial, passed: o.trial % 2 === 0, contaminated: false, stopReason: 'finish', steps: 3,
      usage: { promptTokens: 1000, cachedPromptTokens: 0, completionTokens: 100 }, costUsd: 0.001, wallMs: 5, editsViaTool: 1, editsViaBash: 0,
    };
  };
  return { fn, calls };
}

describe('planMatrix', () => {
  it('is task-major and has tasks × models × configs × k cells', () => {
    const cells = planMatrix(tasks, models, configs, 3);
    expect(cells).toHaveLength(2 * 1 * 2 * 3);
    expect(cells.slice(0, 6).every(c => c.taskId === 'a')).toBe(true); // all of task a first
    expect(cells[0]).toEqual({ taskId: 'a', model: models[0]!.label, config: configs[0]!.name, trial: 0 });
    expect(cells[1]!.trial).toBe(1);
  });
});

describe('estimateCost', () => {
  it('weights thinking models more heavily', () => {
    const think = MODELS.find(m => m.label === 'deepseek-flash-think')!;
    const plain = MODELS.find(m => m.label === 'deepseek-flash')!;
    expect(isThinking(think)).toBe(true);
    expect(isThinking(plain)).toBe(false);
    const cell = (m: string) => [{ taskId: 'a', model: m, config: 'full', trial: 0 }];
    expect(estimateCost(cell(think.label), MODELS)).toBeGreaterThan(estimateCost(cell(plain.label), MODELS));
  });
  it('scales linearly with cells', () => {
    const one = estimateCost(planMatrix([task('a')], models, configs, 1), MODELS);
    const many = estimateCost(planMatrix(tasks, models, configs, 3), MODELS);
    expect(many).toBeCloseTo(one * 6, 10);
  });
});

describe('runBench', () => {
  const base = (dir: string, extra: object = {}) => ({ benchId: 'b1', runsDir: dir, tasks, models, configs, k: 2, concurrency: 2, maxUsd: 100, dryRun: false, apiKey: 'k', tasksRoot: '/t', ...extra });

  it('runs every cell, appends results.jsonl, writes bench.json', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hl-bench-'));
    const { fn } = fakeRunOne();
    const recs = await runBench({ ...base(dir), runOneFn: fn });
    expect(recs).toHaveLength(2 * 2 * 2);
    const lines = readFileSync(join(dir, 'b1', 'results.jsonl'), 'utf8').trim().split('\n');
    expect(lines).toHaveLength(8);
    expect(JSON.parse(readFileSync(join(dir, 'b1', 'bench.json'), 'utf8'))).toMatchObject({ k: 2, models: [models[0]!.label], configs: ['full', 'no-feedback'] });
  });

  it('over budget → BudgetError, nothing runs, no results file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hl-bench-'));
    const { fn, calls } = fakeRunOne();
    await expect(runBench({ ...base(dir, { maxUsd: 0.0000001 }), runOneFn: fn })).rejects.toBeInstanceOf(BudgetError);
    expect(calls).toHaveLength(0);
    expect(existsSync(join(dir, 'b1', 'results.jsonl'))).toBe(false);
  });

  it('dryRun returns [] and writes nothing', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hl-bench-'));
    const { fn, calls } = fakeRunOne();
    expect(await runBench({ ...base(dir, { dryRun: true }), runOneFn: fn })).toEqual([]);
    expect(calls).toHaveLength(0);
    expect(existsSync(join(dir, 'b1'))).toBe(false);
  });

  it('resume: cells already in results.jsonl are not re-run and nothing is duplicated', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hl-bench-'));
    const first = fakeRunOne();
    const all = await runBench({ ...base(dir), runOneFn: first.fn });
    // keep only 3 records, as if the bench died midway
    mkdirSync(join(dir, 'b2'), { recursive: true });
    writeFileSync(join(dir, 'b2', 'results.jsonl'), all.slice(0, 3).map(r => JSON.stringify({ ...r, benchId: 'b2' })).join('\n') + '\n');
    const second = fakeRunOne();
    const recs = await runBench({ ...base(dir, { benchId: 'b2' }), runOneFn: second.fn });
    expect(second.calls).toHaveLength(5);
    expect(recs).toHaveLength(8);
    expect(new Set(recs.map(r => r.runId)).size).toBe(8);
  });

  it('never exceeds the concurrency limit', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hl-bench-'));
    const inFlight = { now: 0, max: 0 };
    const { fn } = fakeRunOne({ inFlight, delayMs: 10 });
    await runBench({ ...base(dir, { concurrency: 3, k: 3 }), runOneFn: fn });
    expect(inFlight.max).toBe(3);
  });

  it('dispatches in task-major order', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hl-bench-'));
    const { fn, calls } = fakeRunOne();
    await runBench({ ...base(dir, { concurrency: 1 }), runOneFn: fn });
    expect(calls.slice(0, 4).every(c => c.startsWith('a/'))).toBe(true);
  });

  it('reports progress after each run', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hl-bench-'));
    const { fn } = fakeRunOne();
    const seen: number[] = [];
    await runBench({ ...base(dir), runOneFn: fn, onProgress: (p: any) => seen.push(p.done) });
    expect(seen.at(-1)).toBe(8);
  });

  it('a crashing run is recorded as an error, and the bench continues', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hl-bench-'));
    let n = 0;
    const flaky = async (o: any) => { if (n++ === 0) throw new Error('boom'); return fakeRunOne().fn(o); };
    const recs = await runBench({ ...base(dir), runOneFn: flaky });
    expect(recs).toHaveLength(8);
    expect(recs.filter(r => r.stopReason === 'error' && !r.passed)).toHaveLength(1);
  });
});
