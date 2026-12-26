// The Anthropic adapter against a local HTTP server that checks what the real API checks.
import { describe, it, expect, afterEach } from 'vitest';
import type { Msg, ModelSpec, ToolDef } from '../src/types.ts';
import { createClient } from '../src/providers/client.ts';
import { ANTHROPIC_VERSION, anthropicUsage, fromAnthropic, toAnthropic } from '../src/providers/anthropic.ts';
import { costOf } from '../src/providers/pricing.ts';
import { resolveModel } from '../src/providers/registry.ts';
import { mockServer, type Reply, type SeenRequest } from './helpers/mock-server.ts';

const tools: ToolDef[] = [{ type: 'function', function: { name: 'bash', description: 'Run a command.', parameters: { type: 'object', properties: { command: { type: 'string' } }, required: ['command'] } } }];
const start: Msg[] = [{ role: 'system', content: 'You are an agent.' }, { role: 'user', content: 'Fix it.' }];

// A thinking reply as the API sends it: signed, text omitted, plus a field and a block type we know nothing about.
const thinkingReply = {
  id: 'msg_1', type: 'message', role: 'assistant', stop_reason: 'tool_use',
  content: [
    { type: 'thinking', thinking: '', signature: 'c2lnbmVk==' },
    { type: 'redacted_thinking', data: 'b3BhcXVl' },
    { type: 'text', text: 'Looking — “now”.', citations: null },
    { type: 'tool_use', id: 'toolu_1', name: 'bash', input: { command: 'ls "a b"\n' }, caller: { type: 'direct' } },
    { type: 'tool_use', id: 'toolu_2', name: 'bash', input: {} },
  ],
  usage: { input_tokens: 10, cache_read_input_tokens: 700, cache_creation_input_tokens: 290, output_tokens: 40 },
};
const doneReply = { ...thinkingReply, id: 'msg_2', stop_reason: 'end_turn', content: [{ type: 'text', text: 'Done.' }] };

let server: Awaited<ReturnType<typeof mockServer>> | undefined;
afterEach(async () => { await server?.close(); server = undefined; });
async function setup(answer: (r: SeenRequest, n: number) => Reply, o: Partial<ModelSpec> = {}) {
  server = await mockServer(answer);
  const spec = { ...resolveModel('anthropic/claude-haiku-5-5'), ...o, baseURL: server.url } as ModelSpec;
  return { seen: server.seen, client: createClient(spec, 'test-key', { sleep: async () => {}, maxRetries: 2 }) };
}

describe('round trip', () => {
  it('sends a valid first request', async () => {
    const { seen, client } = await setup(() => ({ body: thinkingReply }));
    await client.chat({ messages: start, tools, temperature: 0.2 });
    const { url, headers, body } = seen[0]!;
    expect(url).toBe('/v1/messages');
    expect(headers).toMatchObject({ 'x-api-key': 'test-key', 'anthropic-version': ANTHROPIC_VERSION, 'content-type': 'application/json' });
    expect(headers.authorization).toBeUndefined();
    // No temperature: this API version answers it with a 400.
    expect(body).toEqual({
      model: 'claude-haiku-5-5', max_tokens: 16_000, cache_control: { type: 'ephemeral' },
      system: 'You are an agent.', messages: [{ role: 'user', content: [{ type: 'text', text: 'Fix it.' }] }],
      tools: [{ name: 'bash', description: 'Run a command.', input_schema: (tools[0] as any).function.parameters }],
    });
  });

  it('turns tool_use into tool calls and echoes every block unchanged', async () => {
    const { seen, client } = await setup((_r, n) => ({ body: n ? doneReply : thinkingReply }));
    const first = await client.chat({ messages: start, tools });
    expect(first).toMatchObject({
      content: 'Looking — “now”.',
      toolCalls: [{ id: 'toolu_1', name: 'bash', argsJson: '{"command":"ls \\"a b\\"\\n"}' }, { id: 'toolu_2', name: 'bash', argsJson: '{}' }],
      usage: { promptTokens: 1000, cachedPromptTokens: 700, cacheWriteTokens: 290, completionTokens: 40 },
    });

    // Exactly what src/agent/loop.ts does with it: push the reply, the results, and then a note.
    const history: Msg[] = [...start, first.assistantMessage,
      { role: 'tool', tool_call_id: 'toolu_1', content: 'x.js' }, { role: 'tool', tool_call_id: 'toolu_2', content: '' },
      { role: 'user', content: 'Test results after your edit: ok' }];
    const second = await client.chat({ messages: history, tools });
    expect(second).toMatchObject({ content: 'Done.', toolCalls: [] });

    const { messages } = seen[1]!.body;
    expect(messages[1]).toEqual({ role: 'assistant', content: thinkingReply.content });
    expect(JSON.stringify(messages[1].content)).toBe(JSON.stringify(thinkingReply.content)); // same order of keys too
    // Every result in one user turn, before any text.
    expect(messages[2]).toEqual({ role: 'user', content: [
      { type: 'tool_result', tool_use_id: 'toolu_1', content: 'x.js' }, { type: 'tool_result', tool_use_id: 'toolu_2' },
      { type: 'text', text: 'Test results after your edit: ok' },
    ] });
    expect(messages.map((m: any) => m.role)).toEqual(['user', 'assistant', 'user']);
  });

  it('each request starts with the one before (what caching and signed thinking need)', async () => {
    const { seen, client } = await setup(() => ({ body: thinkingReply }));
    const history: Msg[] = [...start];
    for (let i = 0; i < 3; i++) {
      const r = await client.chat({ messages: history, tools });
      history.push(r.assistantMessage, ...r.toolCalls.map(c => ({ role: 'tool' as const, tool_call_id: c.id, content: `r${i}` })));
    }
    for (let i = 1; i < 3; i++) {
      const before = seen[i - 1]!.body, now = seen[i]!.body;
      expect(now.messages.slice(0, before.messages.length)).toEqual(before.messages);
      expect([now.system, now.tools]).toEqual([before.system, before.tools]);
    }
  });

  it('chat history from another model converts too, even with broken arguments', () => {
    const msg = { role: 'assistant', content: 'hm', tool_calls: [{ id: 'a', type: 'function', function: { name: 'bash', arguments: '{"command": "l' } }] } as Msg;
    expect(toAnthropic([...start, msg]).messages[1]).toEqual({ role: 'assistant', content: [{ type: 'text', text: 'hm' }, { type: 'tool_use', id: 'a', name: 'bash', input: {} }] });
  });

  it('a call cut off by max_tokens is not run', () => {
    expect(fromAnthropic({ ...thinkingReply, stop_reason: 'max_tokens' }).toolCalls).toEqual([]);
  });

  it('extraBody, headers and maxTokens reach the request', async () => {
    const { seen, client } = await setup(() => ({ body: doneReply }), { extraBody: { output_config: { effort: 'low' } }, headers: { 'anthropic-workspace-id': 'w' }, quirks: { maxTokens: 99 } });
    await client.chat({ messages: start, tools: [] });
    expect(seen[0]!.body).toMatchObject({ max_tokens: 99, output_config: { effort: 'low' } });
    expect('tools' in seen[0]!.body).toBe(false);
    expect(seen[0]!.headers['anthropic-workspace-id']).toBe('w');
  });
});

describe('usage', () => {
  it('cache reads and writes are part of the prompt, each at its own rate', () => {
    const u = anthropicUsage(thinkingReply.usage);
    expect(costOf(u, { inputHit: 0.01, inputMiss: 0.1, output: 0.5, cacheWrite: 0.125 })).toBeCloseTo((700 * 0.01 + 290 * 0.125 + 10 * 0.1 + 40 * 0.5) / 1e6, 15);
  });
  it('missing usage is zeros', () => {
    expect(anthropicUsage(undefined)).toEqual({ promptTokens: 0, cachedPromptTokens: 0, completionTokens: 0 });
  });
});

describe('failures', () => {
  const overloaded = { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } };
  it('retries 529 and broken bodies, then succeeds', async () => {
    const { seen, client } = await setup((_r, n) => (n === 0 ? { status: 529, body: overloaded } : n === 1 ? { body: '<html>' } : { body: doneReply }));
    await expect(client.chat({ messages: start, tools })).resolves.toMatchObject({ content: 'Done.' });
    expect(seen).toHaveLength(3);
  });
  it('does not retry a 400, and passes on what the API said', async () => {
    const { seen, client } = await setup(() => ({ status: 400, body: { type: 'error', error: { type: 'invalid_request_error', message: 'bad field' } } }));
    await expect(client.chat({ messages: start, tools })).rejects.toMatchObject({ message: '400 bad field', status: 400 });
    expect(seen).toHaveLength(1);
  });
  it('never follows a redirect with the key', async () => {
    const other = await mockServer(() => ({ body: doneReply }));
    try {
      const { client } = await setup(() => ({ status: 307, headers: { location: `${other.url}/v1/messages` }, body: {} }));
      const err = await client.chat({ messages: start, tools }).catch(e => e as Error);
      expect(err).toBeInstanceOf(Error);
      expect((err as Error).message).not.toContain('test-key');
      expect(other.seen).toHaveLength(0);
    } finally { await other.close(); }
  });
});
