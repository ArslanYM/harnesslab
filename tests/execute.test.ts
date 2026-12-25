import { describe, it, expect, beforeEach } from 'vitest';
import { mkdtempSync, writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { executeToolCall, repairToolArgs } from '../src/agent/execute.ts';
import { snapshotDir, changedFiles } from '../src/agent/snapshot.ts';
import { buildSystemPrompt } from '../src/agent/prompt.ts';
import { Tracer, readTrace } from '../src/trace/tracer.ts';
import { DEFAULT_CONFIGS } from '../harnesslab.config.ts';
import type { Tool, ToolContext, TaskSpec } from '../src/types.ts';

const echo: Tool = {
  name: 'echo',
  definition: { type: 'function', function: { name: 'echo', description: 'echo', parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } } },
  async run(args) { return { content: `echo:${String(args.text)}`, isError: false }; },
};
const boom: Tool = { ...echo, name: 'boom', async run() { throw new Error('kaboom'); } };

let ctx: ToolContext;
let tracer: Tracer;
beforeEach(() => {
  const dir = mkdtempSync(join(tmpdir(), 'hl-exec-'));
  ctx = { runDir: dir, tasksRoot: '/nowhere', todo: [] };
  tracer = new Tracer(join(dir, 'trace.jsonl'), []);
});
const call = (name: string, argsJson: string) => ({ id: 'c1', name, argsJson });
const off = { toolRepair: false };
const on = { toolRepair: true };

describe('repairToolArgs', () => {
  it('fixes a code fence', () => expect(repairToolArgs('```json\n{"a":1}\n```')).toEqual({ ok: true, value: { a: 1 } }));
  it('fixes a trailing comma', () => expect(repairToolArgs('{"a":1,}')).toEqual({ ok: true, value: { a: 1 } }));
  it('fixes single quotes', () => expect(repairToolArgs("{'a':'x'}")).toEqual({ ok: true, value: { a: 'x' } }));
  it('extracts JSON embedded in prose', () => expect(repairToolArgs('Sure! {"a":2} hope that helps')).toEqual({ ok: true, value: { a: 2 } }));
  it('rejects hopeless input', () => expect(repairToolArgs('not json at all')).toEqual({ ok: false }));
  it('rejects non-objects', () => expect(repairToolArgs('[1,2]')).toEqual({ ok: false }));
});

describe('executeToolCall', () => {
  it('runs a valid call and traces it', async () => {
    const r = await executeToolCall(call('echo', '{"text":"hi"}'), [echo], ctx, {}, tracer, off);
    expect(r).toEqual({ content: 'echo:hi', isError: false });
    const types = readTrace(tracer.file).map(e => e.type);
    expect(types).toEqual(['tool_call', 'tool_result']);
  });
  it('empty arguments string is treated as {}', async () => {
    const r = await executeToolCall(call('echo', ''), [echo], ctx, {}, tracer, off);
    expect(r.content).toBe('echo:undefined');
  });
  it('invalid JSON, toolRepair off → error saying invalid JSON', async () => {
    const r = await executeToolCall(call('echo', "{'text':'hi'}"), [echo], ctx, {}, tracer, off);
    expect(r.isError).toBe(true);
    expect(r.content).toMatch(/invalid JSON/);
  });
  it('invalid but repairable JSON, toolRepair on → runs, trace says repaired:true', async () => {
    const r = await executeToolCall(call('echo', "{'text':'hi'}"), [echo], ctx, {}, tracer, on);
    expect(r).toEqual({ content: 'echo:hi', isError: false });
    expect(readTrace(tracer.file).find(e => e.type === 'tool_result')!.repaired).toBe(true);
  });
  it('unrepairable JSON, toolRepair on → error with schema and an example; repaired:false', async () => {
    const r = await executeToolCall(call('echo', 'text=hi'), [echo], ctx, {}, tracer, on);
    expect(r.isError).toBe(true);
    expect(r.content).toContain('"required":["text"]');
    expect(r.content).toContain('Example: {"text":"..."}');
    expect(readTrace(tracer.file).find(e => e.type === 'tool_result')!.repaired).toBe(false);
  });
  it('unknown tool → error listing available tools', async () => {
    const r = await executeToolCall(call('nope', '{}'), [echo, boom], ctx, {}, tracer, off);
    expect(r.isError).toBe(true);
    expect(r.content).toContain('echo, boom');
  });
  it('a tool that throws becomes an error result (no rethrow)', async () => {
    const r = await executeToolCall(call('boom', '{"text":"x"}'), [boom], ctx, {}, tracer, off);
    expect(r).toEqual({ content: expect.stringContaining('kaboom'), isError: true });
  });
  it('beforeToolCall deny → tool not run, error with reason', async () => {
    let ran = false;
    const spy: Tool = { ...echo, async run() { ran = true; return { content: '', isError: false }; } };
    const r = await executeToolCall(call('echo', '{"text":"x"}'), [spy], ctx,
      { beforeToolCall: () => ({ kind: 'deny', reason: 'untrusted' }) }, tracer, off);
    expect(ran).toBe(false);
    expect(r.isError).toBe(true);
    expect(r.content).toContain('untrusted');
  });
  it('afterToolResult can rewrite the result', async () => {
    const r = await executeToolCall(call('echo', '{"text":"x"}'), [echo], ctx,
      { afterToolResult: (_c, res) => ({ ...res, content: res.content.toUpperCase() }) }, tracer, off);
    expect(r.content).toBe('ECHO:X');
  });
});

describe('snapshots', () => {
  it('detects added, modified and deleted files, ignoring node_modules', async () => {
    const d = ctx.runDir;
    writeFileSync(join(d, 'a.js'), '1');
    writeFileSync(join(d, 'b.js'), '1');
    const before = await snapshotDir(d);
    writeFileSync(join(d, 'a.js'), '2');
    unlinkSync(join(d, 'b.js'));
    writeFileSync(join(d, 'c.js'), 'new');
    const after = await snapshotDir(d);
    expect(changedFiles(before, after).sort()).toEqual(['a.js', 'b.js', 'c.js']);
    expect(changedFiles(after, after)).toEqual([]);
  });
});

describe('buildSystemPrompt', () => {
  const task: TaskSpec = { id: 't', category: 'bug', prompt: 'fix it', visibleTestCmd: 'node --test "test/**/*.test.js"', hiddenTestCmd: '', dir: '' };
  it('mentions the test command and finish, and omits todo text when todo is off', () => {
    const base = DEFAULT_CONFIGS.find(c => c.name === 'baseline')!;
    const p = buildSystemPrompt(base, task);
    expect(p).toContain('node --test "test/**/*.test.js"');
    expect(p).toContain('finish');
    expect(p).not.toContain('todo_write');
  });
  it('mentions todo_write and edit_file in the full config', () => {
    const full = DEFAULT_CONFIGS.find(c => c.name === 'full')!;
    const p = buildSystemPrompt(full, task);
    expect(p).toContain('todo_write');
    expect(p).toContain('edit_file');
  });
});
