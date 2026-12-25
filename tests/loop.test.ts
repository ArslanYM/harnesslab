// Tests for YOUR agent loop (Task 7). Run: npx vitest run tests/loop.test.ts
import { describe, it, expect, beforeEach } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runAgent } from '../src/agent/loop.ts';
import { toolsFor } from '../src/agent/tools/index.ts';
import { Tracer, readTrace } from '../src/trace/tracer.ts';
import { DEFAULT_CONFIGS } from '../harnesslab.config.ts';
import { fakeModel, type ScriptStep } from './helpers/fake-model.ts';
import type { AgentMessage, HarnessConfig, TaskSpec } from '../src/types.ts';

const cfg = (name: string, over: Partial<HarnessConfig> = {}): HarnessConfig => ({ ...DEFAULT_CONFIGS.find(c => c.name === name)!, ...over });
const task: TaskSpec = { id: 't', category: 'bug', prompt: 'Fix the bug in a.js', visibleTestCmd: 'node --test', hiddenTestCmd: '', dir: '' };

let runDir: string;
let tracer: Tracer;
beforeEach(() => {
  runDir = mkdtempSync(join(tmpdir(), 'hl-loop-'));
  writeFileSync(join(runDir, 'a.js'), 'export const x = 1;\n');
  tracer = new Tracer(join(mkdtempSync(join(tmpdir(), 'hl-loop-trace-')), 't.jsonl'), []);
});

async function go(script: ScriptStep[], config = cfg('baseline'), extra: { feedbackCalls?: { n: number }; hooks?: any } = {}) {
  const model = fakeModel(script);
  const outcome = await runAgent({
    task, runDir, config, model, tools: toolsFor(config), tracer, hooks: extra.hooks,
    runVisibleTests: async () => { if (extra.feedbackCalls) extra.feedbackCalls.n++; return 'ok 1 - all tests pass'; },
  });
  return { model, outcome };
}

const finish = { toolCalls: [{ name: 'finish', args: { summary: 'done' } }] };
const read = { toolCalls: [{ name: 'read_file', args: { path: 'a.js' } }] };

describe('runAgent — stopping', () => {
  it('STEP 1-2: the first request is [system, user] with the task prompt', async () => {
    const { model } = await go([finish]);
    const first = model.requests[0]!;
    expect(first.map(m => m.role)).toEqual(['system', 'user']);
    expect(first[1]!.content).toContain('Fix the bug in a.js');
  });

  it('STEP 3: stops with no_tool_call when the model just replies with text', async () => {
    const { outcome } = await go([{ content: 'I think it is fine.' }]);
    expect(outcome.stopReason).toBe('no_tool_call');
    expect(outcome.steps).toBe(1);
  });

  it('STEP 6: stops with finish after the finish tool runs (steps = 2)', async () => {
    const { outcome } = await go([read, finish]);
    expect(outcome.stopReason).toBe('finish');
    expect(outcome.steps).toBe(2);
  });

  it('STEP 2: stops with max_steps when the model never finishes', async () => {
    const { outcome } = await go(Array(10).fill(read), cfg('baseline', { maxSteps: 3 }));
    expect(outcome.stopReason).toBe('max_steps');
    expect(outcome.steps).toBe(3);
  });

  it('a model error stops the run with stopReason "error" — no exception escapes', async () => {
    const { outcome } = await go([read, { throws: true }]);
    expect(outcome.stopReason).toBe('error');
  });
});

describe('runAgent — the conversation', () => {
  it('STEP 4-5: the assistant message is echoed back, followed by a tool message with the matching tool_call_id', async () => {
    const { model } = await go([read, finish]);
    const second = model.requests[1]!;
    const assistant = second[2] as any;
    const toolMsg = second[3] as any;
    expect(assistant.role).toBe('assistant');
    expect(assistant.tool_calls[0].id).toBe('call_0_0');
    expect(toolMsg.role).toBe('tool');
    expect(toolMsg.tool_call_id).toBe('call_0_0');
    expect(toolMsg.content).toContain('export const x = 1;');
  });

  it('STEP 4: reasoning_content is echoed back verbatim (DeepSeek requires it)', async () => {
    const { model } = await go([{ ...read, reasoningContent: 'let me look at a.js' }, finish]);
    expect((model.requests[1]![2] as any).reasoning_content).toBe('let me look at a.js');
  });

  it('two tool calls in one step → two tool messages, in order', async () => {
    const both = { toolCalls: [{ name: 'read_file', args: { path: 'a.js' } }, { name: 'bash', args: { command: 'echo hi' } }] };
    const { model } = await go([both, finish]);
    const msgs = model.requests[1]!.slice(3) as any[];
    expect(msgs.map(m => m.tool_call_id)).toEqual(['call_0_0', 'call_0_1']);
  });

  it('source metadata never reaches model.chat (the API would reject unknown fields)', async () => {
    const { model } = await go([read, finish]);
    for (const req of model.requests) for (const m of req) expect('source' in m).toBe(false);
  });

  it('broken tool-call JSON is repaired when toolRepair is on (config is passed through)', async () => {
    const { model } = await go([{ toolCalls: [{ name: 'bash', args: "{'command':'echo repaired'}" }] }, finish], cfg('full'));
    const toolMsg = model.requests[1]![3] as any;
    expect(toolMsg.content).toContain('repaired');
    expect(toolMsg.content).toContain('exit code: 0');
  });

  it('usage is summed across model calls', async () => {
    const { outcome } = await go([read, read, finish]);
    expect(outcome.usage).toEqual({ promptTokens: 300, cachedPromptTokens: 0, completionTokens: 30 });
  });

  it('writes one model_call trace event per step', async () => {
    await go([read, finish]);
    expect(readTrace(tracer.file).filter(e => e.type === 'model_call')).toHaveLength(2);
  });

  it('beforeModelCall hook receives AgentMessage[] with sources', async () => {
    const seen: AgentMessage[][] = [];
    await go([finish], cfg('baseline'), { hooks: { beforeModelCall: (m: AgentMessage[]) => { seen.push([...m]); return m; } } });
    expect(seen[0]!.map(m => m.source)).toEqual(['system', 'user']);
  });
});

describe('runAgent — STEP 7: detecting edits and test feedback', () => {
  const bashEdit = { toolCalls: [{ name: 'bash', args: { command: 'echo "export const y = 2;" > b.js' } }] };
  const toolEdit = { toolCalls: [{ name: 'write_file', args: { path: 'a.js', content: 'export const x = 2;\n' } }] };

  it('a file changed via bash counts as editsViaBash', async () => {
    const { outcome } = await go([bashEdit, finish]);
    expect(outcome.editsViaBash).toBe(1);
    expect(outcome.editsViaTool).toBe(0);
  });

  it('a file changed via write_file counts as editsViaTool', async () => {
    const { outcome } = await go([toolEdit, finish]);
    expect(outcome.editsViaTool).toBe(1);
    expect(outcome.editsViaBash).toBe(0);
  });

  it('feedback is injected after an edit when testFeedback is on', async () => {
    const calls = { n: 0 };
    const { model } = await go([bashEdit, finish], cfg('baseline', { testFeedback: true }), { feedbackCalls: calls });
    expect(calls.n).toBe(1);
    const last = model.requests[1]!.at(-1) as any;
    expect(last.role).toBe('user');
    expect(last.content).toContain('Test results after your edit');
    expect(last.content).toContain('all tests pass');
  });

  it('no feedback when testFeedback is off', async () => {
    const calls = { n: 0 };
    await go([bashEdit, finish], cfg('baseline'), { feedbackCalls: calls });
    expect(calls.n).toBe(0);
  });

  it('no feedback when nothing changed, even with testFeedback on', async () => {
    const calls = { n: 0 };
    await go([read, finish], cfg('baseline', { testFeedback: true }), { feedbackCalls: calls });
    expect(calls.n).toBe(0);
  });
});
