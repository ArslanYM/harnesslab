import { describe, it, expect } from 'vitest';
import { builtinPrice, callCost, costOf, parseCatalogPrice, withPrice } from '../src/providers/pricing.ts';
import { MODELS_FILE, resolveModel, validateEntries } from '../src/providers/registry.ts';
import { estimateCost, isThinking } from '../src/runner/bench.ts';
import type { ModelSpec } from '../src/types.ts';

const price = { inputHit: 0.1, inputMiss: 1, output: 2 };
const M = 1_000_000;

/** Stands in for OpenRouter's catalog; counts how often it was asked and with what. */
function catalog(data: unknown, status = 200) {
  const asked: Array<{ url: string; init: any }> = [];
  const fake = (async (url: string, init: any) => { asked.push({ url, init }); return new Response(JSON.stringify({ data }), { status }); }) as unknown as typeof fetch;
  return { asked, fetch: fake };
}
const row = { id: 'z-ai/glm', pricing: { prompt: '0.0000001', completion: '0.0000005', input_cache_read: '0.00000001', input_cache_write: '0.000000125', overrides: [{ min_prompt_tokens: 100000, prompt: '0.0000005', completion: '0.0000025' }] } };

describe('price order', () => {
  it('1. the user\'s entry wins over the built-in price and the catalog', async () => {
    const entries = validateEntries([{ provider: 'openai', id: 'gpt-6-luna', price }, { provider: 'openrouter', id: 'z-ai/glm', price }]);
    const c = catalog([row]);
    for (const name of ['openai/gpt-6-luna', 'openrouter/z-ai/glm']) {
      expect(await withPrice(resolveModel(name, entries), c)).toMatchObject({ price, priceSource: MODELS_FILE });
    }
    expect(c.asked).toHaveLength(0);
  });

  it('2. then the date-stamped built-in price, without asking anyone', async () => {
    const c = catalog([]);
    const m = await withPrice(resolveModel('anthropic/claude-haiku-5-5'), c);
    expect(m.price).toMatchObject({ inputHit: 0.01, inputMiss: 0.1, output: 0.5, cacheWrite: 0.125 });
    expect(m.priceSource).toMatch(/^built-in \d{4}-\d\d-\d\d/);
    expect(c.asked).toHaveLength(0);
  });

  it('3. then OpenRouter\'s public catalog, asked without a key', async () => {
    const c = catalog([row]);
    const m = await withPrice(resolveModel('openrouter/z-ai/glm'), c);
    expect(m.price).toEqual({ inputHit: 0.01, inputMiss: 0.1, output: 0.5, cacheWrite: 0.125, tiers: [{ above: 100_000, inputHit: 0.01, inputMiss: 0.5, output: 2.5, cacheWrite: 0.125 }] });
    expect(m.priceSource).toMatch(/^OpenRouter catalog \d{4}/);
    expect(c.asked[0]!.url).toBe('https://openrouter.ai/api/v1/models');
    expect(c.asked[0]!.init.headers).toBeUndefined();
  });

  it('4. otherwise it refuses and shows the JSON to add', async () => {
    const c = catalog([row]);
    const err = await withPrice(resolveModel('groq/some-model'), c).catch(e => e as Error);
    expect((err as Error).message).toMatch(/no price for "groq\/some-model"[\s\S]*harnesslab\.models\.json[\s\S]*"provider": "groq"[\s\S]*"id": "some-model"[\s\S]*"price"/);
    expect(c.asked).toHaveLength(0); // the catalog only speaks for openrouter/*
  });

  it('never settles for $0: unlisted, free and router rows, or no catalog at all, are refusals', async () => {
    const m = resolveModel('openrouter/z-ai/glm');
    for (const data of [[], [{ id: 'z-ai/glm' }], [{ id: 'z-ai/glm', pricing: { prompt: '0', completion: '0' } }], [{ id: 'z-ai/glm', pricing: { prompt: '-1', completion: '-1' } }]]) {
      await expect(withPrice(m, catalog(data))).rejects.toThrow(/no price/);
    }
    await expect(withPrice(m, catalog([], 503))).rejects.toThrow(/could not read OpenRouter's price catalog/);
  });

  it('only ollama on this machine is free', () => {
    expect(resolveModel('ollama/qwen3')).toMatchObject({ price: { inputHit: 0, inputMiss: 0, output: 0 }, priceSource: 'local, free' });
  });

  it('an announced price change starts on its day', () => {
    expect(builtinPrice('google', 'gemini-3.8-flash', new Date('2026-12-31T23:00:00Z'))!.price.inputMiss).toBe(0.75);
    expect(builtinPrice('google', 'gemini-3.8-flash', new Date('2027-01-01T00:00:00Z'))!.price.inputMiss).toBe(1.5);
  });
});

describe('costOf', () => {
  it('bills cache writes at their own rate, or as input if there is none', () => {
    const u = { promptTokens: 3 * M, cachedPromptTokens: M, cacheWriteTokens: M, completionTokens: 0 };
    expect(costOf(u, { ...price, cacheWrite: 1.25 })).toBeCloseTo(0.1 + 1.25 + 1, 10);
    expect(costOf(u, price)).toBeCloseTo(0.1 + 1 + 1, 10);
  });

  it('a prompt longer than the tier is billed entirely at the tier\'s rates', () => {
    const tiered = { ...price, tiers: [{ above: 200, inputHit: 1, inputMiss: 10, output: 20 }, { above: 100, inputHit: 0.5, inputMiss: 5, output: 10 }] };
    const at = (promptTokens: number) => costOf({ promptTokens, cachedPromptTokens: 0, completionTokens: 0 }, tiered) * M / promptTokens;
    expect([100, 101, 200, 201].map(at).map(Math.round)).toEqual([1, 5, 5, 10]);
  });

  it('time-of-day prices in the catalog are budgeted at the dearer rate', () => {
    expect(parseCatalogPrice({ prompt: '0.000001', completion: '0.000002', overrides: [{ utc_start: 1, utc_end: 4, prompt: '0.000002', completion: '0.000004' }] }))
      .toEqual({ inputHit: 2, inputMiss: 2, output: 4 });
  });

  it('OpenRouter\'s own charge replaces a catalog price, never a price the user gave', () => {
    const u = { promptTokens: M, cachedPromptTokens: 0, completionTokens: 0, providerCostUsd: 7 };
    expect(callCost(u, { price, priceSource: 'OpenRouter catalog 2026-12-26' })).toBe(7);
    expect(callCost(u, { price, priceSource: MODELS_FILE })).toBeCloseTo(1, 10);
  });
});

describe('estimates', () => {
  const spec = (o: Partial<ModelSpec>): ModelSpec => ({ label: 'm', id: 'm', baseURL: 'https://x', price, ...o });
  it('knows the ways to switch reasoning off, and otherwise errs high', () => {
    expect(isThinking(spec({}))).toBe(true);
    for (const extraBody of [{ thinking: { type: 'disabled' } }, { enable_thinking: false }, { reasoning_effort: 'none' }]) expect(isThinking(spec({ extraBody }))).toBe(false);
    expect(isThinking(spec({ quirks: { thinking: false } }))).toBe(false);
  });
  it('includes cache writes', () => {
    const cells = [{ taskId: 't', model: 'm', config: 'full', trial: 0 }];
    expect(estimateCost(cells, [spec({ price: { ...price, cacheWrite: 1.25 } })])).toBeGreaterThan(estimateCost(cells, [spec({})]));
  });
});
