// What a call costs. Order: the user's price, then a built-in list price, then OpenRouter's public catalog.
// No price means no run: a guessed $0 would silently switch off --max-usd and rank that model "cheapest".
import type { ModelSpec, Price, Rates, Usage } from '../types.ts';
import { KNOWN_MODELS, PRESETS, PRICES_CHECKED } from './presets.ts';
import type { ResolvedModel } from './registry.ts';

/** The rates for one request: the highest tier its prompt is longer than, else the base rates. */
export function ratesFor(price: Price, promptTokens: number): Rates {
  const over = (price.tiers ?? []).filter(t => promptTokens > t.above).sort((a, b) => b.above - a.above);
  return over[0] ?? price;
}

/** USD for one call. Tiers go by prompt length, so for a tiered price never pass a usage summed over calls. */
export function costOf(usage: Usage, price: Price): number {
  const r = ratesFor(price, usage.promptTokens);
  const written = usage.cacheWriteTokens ?? 0;
  // Never negative, should a provider count cache traffic outside the prompt.
  const miss = Math.max(0, usage.promptTokens - usage.cachedPromptTokens - written);
  return (usage.cachedPromptTokens * r.inputHit + written * (r.cacheWrite ?? r.inputMiss) + miss * r.inputMiss + usage.completionTokens * r.output) / 1_000_000;
}

export const CATALOG_SOURCE = 'OpenRouter catalog';
const CATALOG_URL = 'https://openrouter.ai/api/v1/models';

export function builtinPrice(provider: string, id: string, today = new Date()): { price: Price; source: string } | undefined {
  // Local models cost nothing per token; the registry only asks for a preset's own (local) address.
  if (provider === 'ollama') return { price: { inputHit: 0, inputMiss: 0, output: 0 }, source: 'local, free' };
  const day = today.toISOString().slice(0, 10);
  const now = KNOWN_MODELS[`${provider}/${id}`]?.prices?.filter(p => !p.from || p.from <= day).at(-1);
  return now && { price: now.price, source: `built-in ${PRICES_CHECKED}${now.note ? ` (${now.note})` : ''}` };
}

const perMillion = (v: unknown) => (typeof v === 'string' || typeof v === 'number') && Number(v) >= 0
  ? Math.round(Number(v) * 1e12) / 1e6 : undefined;

/** No cached price listed: cache hits are billed as input. */
function catalogRates(p: Record<string, unknown>): Rates | undefined {
  const miss = perMillion(p.prompt), output = perMillion(p.completion);
  if (miss === undefined || output === undefined) return undefined;
  const write = perMillion(p.input_cache_write);
  return { inputHit: perMillion(p.input_cache_read) ?? miss, inputMiss: miss, output, ...(write !== undefined && { cacheWrite: write }) };
}

const dearer = (a: Rates, b: Rates): Rates => ({
  inputHit: Math.max(a.inputHit, b.inputHit), inputMiss: Math.max(a.inputMiss, b.inputMiss), output: Math.max(a.output, b.output),
  ...((a.cacheWrite ?? b.cacheWrite) !== undefined && { cacheWrite: Math.max(a.cacheWrite ?? 0, b.cacheWrite ?? 0) }),
});

/** A price from one catalog row. Prompt-length overrides become tiers; time-of-day ones raise the base (err high). */
export function parseCatalogPrice(pricing: unknown): Price | undefined {
  const p = (pricing ?? {}) as Record<string, unknown>;
  let base = catalogRates(p);
  // Zero (":free" rows) and negative (routers) are not prices to budget with.
  if (!base || !(base.inputMiss > 0 || base.output > 0)) return undefined;
  const tiers: NonNullable<Price['tiers']> = [];
  for (const o of (Array.isArray(p.overrides) ? p.overrides : []) as Array<Record<string, unknown>>) {
    const rates = catalogRates({ ...p, ...o }); // an override lists only what differs
    if (!rates) continue;
    if (typeof o.min_prompt_tokens === 'number') tiers.push({ above: o.min_prompt_tokens, ...rates });
    else base = dearer(base, rates);
  }
  return { ...base, ...(tiers.length && { tiers }) };
}

export interface PricingOptions { fetch?: typeof fetch }

/** The catalog is public: no key is sent. */
export async function catalogPrice(id: string, opts: PricingOptions = {}): Promise<Price | undefined> {
  const res = await (opts.fetch ?? fetch)(CATALOG_URL, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const rows = (await res.json() as { data?: Array<{ id: string; pricing?: unknown }> }).data ?? [];
  return parseCatalogPrice(rows.find(m => m.id === id)?.pricing);
}

/** The message for a model nobody has a price for, with the JSON to add. The placeholders don't validate on purpose. */
export function priceHelp(m: ResolvedModel): string {
  const preset = Object.hasOwn(PRESETS, m.provider ?? '') ? PRESETS[m.provider!] : undefined;
  const custom = !preset || m.baseURL !== preset.baseURL;
  const entry = [
    `    "label": ${JSON.stringify(m.label)},`,
    `    "provider": ${JSON.stringify(m.provider ?? 'custom')},`,
    `    "id": ${JSON.stringify(m.id)},`,
    ...(custom ? [`    "baseURL": ${JSON.stringify(m.baseURL)},`] : []),
    ...(m.apiKeyEnv ? [`    "apiKeyEnv": ${JSON.stringify(m.apiKeyEnv)},`] : []),
    '    "price": { "inputHit": <cached input>, "inputMiss": <input>, "output": <output> }',
  ];
  return [
    `no price for "${m.label}". harnesslab won't guess one: at $0 the --max-usd budget would do nothing.`,
    'Add it to ./harnesslab.models.json, or add "price" to the model\'s entry there',
    '(USD per 1M tokens, from the provider\'s price page):',
    '[', '  {', ...entry, '  }', ']',
  ].join('\n');
}

/** The model with its price, or a refusal that says what to add. */
export async function withPrice(m: ResolvedModel, opts: PricingOptions = {}): Promise<ModelSpec> {
  if (m.price) return m as ModelSpec;
  if (m.provider === 'openrouter' && new URL(m.baseURL).hostname === 'openrouter.ai') {
    let price: Price | undefined;
    try {
      price = await catalogPrice(m.id, opts);
    } catch (e) {
      throw new Error(`could not read OpenRouter's price catalog (${(e as Error).message}).\n${priceHelp(m)}`);
    }
    if (price) return { ...m, price, priceSource: `${CATALOG_SOURCE} ${new Date().toISOString().slice(0, 10)}` };
  }
  throw new Error(priceHelp(m));
}

/**
 * The cost of one call. A catalog price is only the cheapest listed endpoint, so when OpenRouter says what it
 * actually charged, that number is used. A price the user or the price table gave is never overridden.
 */
export function callCost(usage: Usage, model: Pick<ModelSpec, 'price' | 'priceSource'>): number {
  if (model.priceSource?.startsWith(CATALOG_SOURCE) && usage.providerCostUsd !== undefined) return usage.providerCostUsd;
  return costOf(usage, model.price);
}
