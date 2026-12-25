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

describe('costOf', () => {
  it('prices cached, uncached and output tokens', () => {
    expect(costOf({ promptTokens: 1_000_000, cachedPromptTokens: 500_000, completionTokens: 1_000_000 },
      { inputHit: 0.1, inputMiss: 1, output: 2 })).toBeCloseTo(2.55, 10);
  });
});
