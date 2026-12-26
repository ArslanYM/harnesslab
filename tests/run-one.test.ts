// End-to-end single run with a fake model. Needs AUTHOR Task 7 (runAgent) to pass.
import { describe, it, expect, beforeAll } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runOne } from '../src/runner/run-one.ts';
import { loadTasks } from '../src/tasks/tasks.ts';
import { readTrace } from '../src/trace/tracer.ts';
import { DEFAULT_CONFIGS } from '../harnesslab.config.ts';
import { fakeModel } from './helpers/fake-model.ts';
import type { ModelSpec } from '../src/types.ts';

let root: string;
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'hl-runone-'));
  const t = join(root, 'add-fix');
  for (const d of ['repo/src', 'hidden', 'solution/src']) mkdirSync(join(t, d), { recursive: true });
  writeFileSync(join(t, 'task.json'), JSON.stringify({ id: 'add-fix', category: 'bug', prompt: 'add() subtracts. Fix it.', visibleTestCmd: 'echo visible', hiddenTestCmd: 'node --test "__hidden__/**/*.test.js"' }));
  writeFileSync(join(t, 'repo/package.json'), '{"type":"module"}');
  writeFileSync(join(t, 'repo/src/add.js'), 'export const add = (a, b) => a - b;\n');
  writeFileSync(join(t, 'hidden/add.test.js'), "import test from 'node:test';\nimport assert from 'node:assert';\nimport { add } from '../src/add.js';\ntest('adds', () => assert.equal(add(2, 3), 5));\n");
  writeFileSync(join(t, 'solution/src/add.js'), 'export const add = (a, b) => a + b;\n');
});

const spec: ModelSpec = { label: 'fake', id: 'fake', baseURL: 'x', price: { inputHit: 0, inputMiss: 1, output: 2 } };
const baseline = DEFAULT_CONFIGS.find(c => c.name === 'baseline')!;

describe('runOne (needs AUTHOR Task 7)', () => {
  it('a correct fix passes grading, is traced and priced', async () => {
    const [task] = loadTasks(root);
    const tracesDir = mkdtempSync(join(tmpdir(), 'hl-traces-'));
    const client = fakeModel([
      { toolCalls: [{ name: 'write_file', args: { path: 'src/add.js', content: 'export const add = (a, b) => a + b;\n' } }] },
      { toolCalls: [{ name: 'finish', args: { summary: 'fixed' } }] },
    ]);
    const rec = await runOne({ task: task!, model: spec, config: baseline, client, benchId: 'b', trial: 0, tracesDir, tasksRoot: root, apiKey: 'unused' });
    expect(rec).toMatchObject({ benchId: 'b', taskId: 'add-fix', model: 'fake', config: 'baseline', trial: 0, passed: true, contaminated: false, stopReason: 'finish', steps: 2, editsViaTool: 1 });
    expect(rec.runId).toBe('add-fix__fake__baseline__t0');
    expect(rec.costUsd).toBeCloseTo((200 * 1 + 20 * 2) / 1e6, 12);
    const events = readTrace(join(tracesDir, `${rec.runId}.jsonl`)).map(e => e.type);
    expect(events[0]).toBe('run_start');
    expect(events.at(-1)).toBe('run_end');
  });

  it('no fix → fails grading', async () => {
    const [task] = loadTasks(root);
    const rec = await runOne({ task: task!, model: spec, config: baseline, client: fakeModel([{ content: 'looks fine' }]), benchId: 'b', trial: 1, tracesDir: mkdtempSync(join(tmpdir(), 'hl-traces-')), tasksRoot: root, apiKey: 'x' });
    expect(rec.passed).toBe(false);
    expect(rec.stopReason).toBe('no_tool_call');
  });

  it('peeking at grading files marks the run contaminated and failed', async () => {
    const [task] = loadTasks(root);
    const client = fakeModel([
      { toolCalls: [{ name: 'write_file', args: { path: 'src/add.js', content: 'export const add = (a, b) => a + b;\n' } }] },
      { toolCalls: [{ name: 'bash', args: { command: 'cat ../hidden/add.test.js' } }] },
      { toolCalls: [{ name: 'finish', args: { summary: 'x' } }] },
    ]);
    const rec = await runOne({ task: task!, model: spec, config: baseline, client, benchId: 'b', trial: 2, tracesDir: mkdtempSync(join(tmpdir(), 'hl-traces-')), tasksRoot: root, apiKey: 'x' });
    expect(rec.contaminated).toBe(true);
    expect(rec.passed).toBe(false);
  });

  it('cleans up its temp run dir', async () => {
    const [task] = loadTasks(root);
    let seenDir = '';
    await runOne({ task: task!, model: spec, config: baseline, client: fakeModel([{ content: 'x' }]), benchId: 'b', trial: 3,
      tracesDir: mkdtempSync(join(tmpdir(), 'hl-traces-')), tasksRoot: root, apiKey: 'x', onRunDir: d => { seenDir = d; } });
    expect(seenDir).not.toBe('');
    expect(existsSync(seenDir)).toBe(false);
  });

  it('prices call by call: tiers by each prompt, cache writes counted, and "/" in a label is safe', async () => {
    const [task] = loadTasks(root);
    const tracesDir = mkdtempSync(join(tmpdir(), 'hl-traces-'));
    const fake = fakeModel([{ toolCalls: [{ name: 'bash', args: { command: 'true' } }] }, { content: 'done' }]);
    // Two calls of 100 tokens: together over the tier, each on its own under it.
    const client = { chat: async (req: any) => { const r = await fake.chat(req); return { ...r, usage: { ...r.usage, cacheWriteTokens: 50 } }; } };
    const model: ModelSpec = { ...spec, label: 'openrouter/a/b', price: { ...spec.price, cacheWrite: 4, tiers: [{ above: 150, inputHit: 99, inputMiss: 99, output: 99 }] } };
    const rec = await runOne({ task: task!, model, config: baseline, client, benchId: 'b', trial: 0, tracesDir, tasksRoot: root, apiKey: 'unused' });
    expect(rec.usage.cacheWriteTokens).toBe(100);
    expect(rec.costUsd).toBeCloseTo(2 * (50 * 4 + 50 * 1 + 10 * 2) / 1e6, 12);
    expect(rec.model).toBe('openrouter/a/b');
    expect(readTrace(join(tracesDir, `${rec.runId}.jsonl`)).at(-1)!.type).toBe('run_end');
  });
});
