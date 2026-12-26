import { describe, it, expect } from 'vitest';
import { createModelClient, costOf, normalizeUsage } from '../src/model.ts';
import type { ModelSpec } from '../src/types.ts';

const spec: ModelSpec = {
  label: 'test', id: 'm', baseURL: 'http://x',
  extraBody: { thinking: { type: 'disabled' } },
  price: { inputHit: 0.1, inputMiss: 1, output: 2 },
};

const okResponse = {
  choices: [{ message: {
    role: 'assistant', content: '', reasoning_content: 'think',
    tool_calls: [{ id: 'c1', type: 'function', function: { name: 'bash', arguments: '{"command":"ls"}' } }],
  } }],
  usage: { prompt_tokens: 1000, completion_tokens: 50, prompt_cache_hit_tokens: 800, prompt_cache_miss_tokens: 200 },
};

function fakeClient(behaviour: Array<() => unknown>) {
  const bodies: any[] = [];
  let i = 0;
  return {
    bodies,
    chat: { completions: { create: async (body: any) => { bodies.push(body); const f = behaviour[i++]; if (!f) throw new Error('no more'); return f(); } } },
  };
}
const httpError = (status: number) => () => { throw Object.assign(new Error(`HTTP ${status}`), { status }); };

describe('normalizeUsage', () => {
  it('normalises deepseek usage', () => {
    expect(normalizeUsage({ prompt_cache_hit_tokens: 800, prompt_cache_miss_tokens: 200, completion_tokens: 50 }))
      .toEqual({ promptTokens: 1000, cachedPromptTokens: 800, completionTokens: 50 });
  });
  it('normalises openai usage', () => {
    expect(normalizeUsage({ prompt_tokens: 1000, prompt_tokens_details: { cached_tokens: 300 }, completion_tokens: 5 }))
      .toEqual({ promptTokens: 1000, cachedPromptTokens: 300, completionTokens: 5 });
  });
  it('missing usage is zeros', () => {
    expect(normalizeUsage(undefined)).toEqual({ promptTokens: 0, cachedPromptTokens: 0, completionTokens: 0 });
  });
});

describe('createModelClient', () => {
  it('maps response, keeps assistant message verbatim, sends extraBody', async () => {
    const fc = fakeClient([() => okResponse]);
    const client = createModelClient(spec, 'k', { client: fc });
    const r = await client.chat({ messages: [{ role: 'user', content: 'hi' }], tools: [] });
    expect(r.toolCalls).toEqual([{ id: 'c1', name: 'bash', argsJson: '{"command":"ls"}' }]);
    expect(r.reasoningContent).toBe('think');
    expect((r.assistantMessage as any).reasoning_content).toBe('think');
    expect(r.usage.cachedPromptTokens).toBe(800);
    expect(fc.bodies[0].thinking).toEqual({ type: 'disabled' });
    expect(fc.bodies[0].model).toBe('m');
    expect('tools' in fc.bodies[0]).toBe(false); // empty tools are omitted
  });

  it('retries 429 then succeeds', async () => {
    const sleeps: number[] = [];
    const fc = fakeClient([httpError(429), () => okResponse]);
    const client = createModelClient(spec, 'k', { client: fc, sleep: async ms => { sleeps.push(ms); } });
    await client.chat({ messages: [], tools: [] });
    expect(sleeps).toHaveLength(1);
    expect(sleeps[0]).toBeGreaterThanOrEqual(500);
  });

  it('retries network errors (no status)', async () => {
    const fc = fakeClient([() => { throw new Error('ECONNRESET'); }, () => okResponse]);
    const client = createModelClient(spec, 'k', { client: fc, sleep: async () => {} });
    await expect(client.chat({ messages: [], tools: [] })).resolves.toBeTruthy();
  });

  it('honours Retry-After on 429', async () => {
    const sleeps: number[] = [];
    const err = Object.assign(new Error('HTTP 429'), { status: 429, headers: { 'retry-after': '7' } });
    const fc = fakeClient([() => { throw err; }, () => okResponse]);
    const client = createModelClient(spec, 'k', { client: fc, sleep: async ms => { sleeps.push(ms); } });
    await client.chat({ messages: [], tools: [] });
    expect(sleeps[0]).toBeGreaterThanOrEqual(7000);
  });

  it('does not retry programming errors (TypeError)', async () => {
    const fc = fakeClient([() => { throw new TypeError('x is not a function'); }, () => okResponse]);
    const client = createModelClient(spec, 'k', { client: fc, sleep: async () => {} });
    await expect(client.chat({ messages: [], tools: [] })).rejects.toThrow(TypeError);
    expect(fc.bodies).toHaveLength(1);
  });

  it('does not retry 400', async () => {
    const fc = fakeClient([httpError(400), () => okResponse]);
    const client = createModelClient(spec, 'k', { client: fc, sleep: async () => {} });
    await expect(client.chat({ messages: [], tools: [] })).rejects.toThrow('HTTP 400');
    expect(fc.bodies).toHaveLength(1);
  });

  it('gives up after maxRetries', async () => {
    const fc = fakeClient([httpError(503), httpError(503), httpError(503)]);
    const client = createModelClient(spec, 'k', { client: fc, sleep: async () => {}, maxRetries: 2 });
    await expect(client.chat({ messages: [], tools: [] })).rejects.toThrow('HTTP 503');
    expect(fc.bodies).toHaveLength(3);
  });
});

describe('provider quirks', () => {
  const send = async (over: Partial<ModelSpec>, reply: unknown = okResponse, temperature?: number) => {
    const fc = fakeClient([() => reply]);
    const r = await createModelClient({ ...spec, ...over }, 'k', { client: fc, maxRetries: 0 }).chat({ messages: [], tools: [], temperature });
    return { body: fc.bodies[0], r };
  };

  it('DeepSeek requests are byte for byte what 1.1 sent', async () => {
    const { body } = await send({ quirks: { temperature: 'send' } }, okResponse, 0.3);
    expect(JSON.stringify(body)).toBe('{"model":"m","messages":[],"thinking":{"type":"disabled"},"temperature":0.3}');
    expect(JSON.stringify((await send({ quirks: { temperature: 'send' } })).body)).toBe('{"model":"m","messages":[],"thinking":{"type":"disabled"}}');
  });
  it('omits the temperature where it is rejected', async () => {
    expect('temperature' in (await send({ quirks: { temperature: 'omit' }, temperature: 1 }, okResponse, 0.3)).body).toBe(false);
  });
  it('caps output under the name the provider uses', async () => {
    expect((await send({ quirks: { maxTokens: 7 } })).body.max_tokens).toBe(7);
    const { body } = await send({ quirks: { maxTokens: 7, maxTokensParam: 'max_completion_tokens' } });
    expect(body.max_completion_tokens).toBe(7);
    expect('max_tokens' in body).toBe(false);
  });
  it('strips reasoning from the echo only when told to', async () => {
    const { r } = await send({ quirks: { reasoning: 'strip' } });
    expect(r.assistantMessage).not.toHaveProperty('reasoning_content');
    expect(r.assistantMessage).toHaveProperty('tool_calls');
    expect(r.reasoningContent).toBe('think');
  });
  it('echoes fields it does not know (OpenRouter reasoning_details, Gemini thought signatures)', async () => {
    const message = { role: 'assistant', content: null, reasoning_details: [{ type: 'reasoning.encrypted', data: 'x' }],
      tool_calls: [{ id: 'c', type: 'function', function: { name: 'bash', arguments: '{}' }, extra_content: { google: { thought_signature: 'sig' } } }] };
    expect((await send({}, { choices: [{ message }] })).r.assistantMessage).toEqual(message);
  });
  it('reads text out of Mistral\'s content chunks, and echoes the chunks', async () => {
    const content = [{ type: 'thinking', thinking: [{ type: 'text', text: 'hm' }] }, { type: 'text', text: 'hello' }];
    const { r } = await send({}, { choices: [{ message: { role: 'assistant', content } }] });
    expect(r).toMatchObject({ content: 'hello', reasoningContent: 'hm', assistantMessage: { content } });
  });
  it('a 200 that carries an error is an outage, not an empty answer', async () => {
    const error = { code: 429, message: 'slow down' };
    await expect(send({}, { error })).rejects.toMatchObject({ status: 429, message: 'slow down' });
    await expect(send({}, { choices: [{ error, finish_reason: 'error', message: { role: 'assistant', content: '' } }] })).rejects.toMatchObject({ status: 429 });
    await expect(send({}, {})).rejects.toMatchObject({ status: 502 });
  });
  it('arguments sent as an object still arrive as JSON text', async () => {
    const { r } = await send({}, { choices: [{ message: { role: 'assistant', tool_calls: [{ id: 'c', function: { name: 'bash', arguments: { command: 'ls' } } }] } }] });
    expect(r.toolCalls[0]!.argsJson).toBe('{"command":"ls"}');
  });
  it('usage: cache writes, OpenRouter\'s charge, reasoning left out of completion_tokens', () => {
    expect(normalizeUsage({ prompt_tokens: 100, completion_tokens: 10, total_tokens: 150, prompt_tokens_details: { cached_tokens: 20, cache_write_tokens: 30 }, cost: 0.5 }))
      .toEqual({ promptTokens: 100, cachedPromptTokens: 20, cacheWriteTokens: 30, completionTokens: 50, providerCostUsd: 0.5 });
    expect(normalizeUsage({ prompt_tokens: 1, completion_tokens: 1, cost: 0.01, is_byok: true, cost_details: { upstream_inference_cost: 0.2 } }).providerCostUsd).toBeCloseTo(0.21, 10);
  });
});

describe('costOf', () => {
  it('prices cached, uncached and output tokens', () => {
    expect(costOf({ promptTokens: 1_000_000, cachedPromptTokens: 500_000, completionTokens: 1_000_000 },
      { inputHit: 0.1, inputMiss: 1, output: 2 })).toBeCloseTo(2.55, 10);
  });
});
