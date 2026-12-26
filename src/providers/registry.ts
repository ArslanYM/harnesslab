// Turns a model name into a spec: ./harnesslab.models.json, then the built-in aliases, then "provider/model-id".
// The file comes from the folder you run in, which may be someone else's repo, so it is validated strictly and
// can't hold a key. Error messages name fields, never values: a value could be a secret pasted by mistake.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MODELS } from '../../harnesslab.config.ts';
import { redactSecrets } from '../trace/tracer.ts';
import type { ModelSpec, Price, Quirks } from '../types.ts';
import { KNOWN_MODELS, LOCAL_HOSTS, PRESETS, PRICES_CHECKED } from './presets.ts';
import { builtinPrice } from './pricing.ts';

export const MODELS_FILE = 'harnesslab.models.json';

export interface ModelEntry {
  label?: string;
  provider?: string;
  id: string;
  baseURL?: string;
  apiKeyEnv?: string;
  price?: Price;
  extraBody?: Record<string, unknown>;
  headers?: Record<string, string>;
  quirks?: Quirks;
}

/** A model whose price may still be unknown (src/providers/pricing.ts finds or refuses it). */
export type ResolvedModel = Omit<ModelSpec, 'price'> & { price?: Price };

const ENTRY_KEYS = ['label', 'provider', 'id', 'baseURL', 'apiKeyEnv', 'price', 'extraBody', 'headers', 'quirks'];
const LABEL = /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,119}$/;
/** Provider ids may also start with "@" (Cloudflare's "@cf/…"). */
const MODEL_ID = /^[A-Za-z0-9@][A-Za-z0-9._:/@-]{0,119}$/;
const KEY_ENV = /^[A-Z][A-Z0-9_]*_API_KEY$/;
const SECRET_NAME = /auth(?!ors?$)|api[-_]?key|token|secret|cookie|password|^key$/i;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isRate = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0;

function checkRates(p: Record<string, unknown>, extra: string[], fail: (m: string) => never): void {
  const known = ['inputHit', 'inputMiss', 'output', 'cacheWrite', ...extra];
  for (const k of Object.keys(p)) if (!known.includes(k)) fail(`unknown price field "${k}" (known: ${known.join(', ')})`);
  for (const k of ['inputHit', 'inputMiss', 'output']) if (!isRate(p[k])) fail(`price.${k} must be a number ≥ 0 (USD per 1M tokens)`);
  if (p.cacheWrite !== undefined && !isRate(p.cacheWrite)) fail('price.cacheWrite must be a number ≥ 0');
}

/** https only, except on this machine: a key must not cross the network in the clear. */
function checkBaseURL(raw: unknown, fail: (m: string) => never): void {
  if (typeof raw !== 'string') fail('baseURL must be a string');
  let url: URL;
  try { url = new URL(raw as string); } catch { fail('baseURL is not a valid URL'); }
  if (url!.protocol !== 'https:' && !(url!.protocol === 'http:' && LOCAL_HOSTS.includes(url!.hostname))) {
    fail('baseURL must use https (http is allowed for localhost and 127.0.0.1 only)');
  }
  if (url!.username || url!.password) fail('baseURL must not contain a user name or password');
  for (const name of url!.searchParams.keys()) if (SECRET_NAME.test(name)) fail('baseURL must not carry a key in its query');
}

function checkEntry(e: unknown, fail: (m: string) => never): ModelEntry {
  if (!isObject(e)) fail('each entry must be an object');
  const o = e as Record<string, unknown>;
  if ('apiKey' in o || 'api_key' in o) fail('never put a key in this file: remove "apiKey" and name an env var in "apiKeyEnv"');
  if (redactSecrets(JSON.stringify(o), []) !== JSON.stringify(o)) fail('a value looks like an API key: remove it and name an env var in "apiKeyEnv"');
  for (const k of Object.keys(o)) if (!ENTRY_KEYS.includes(k)) fail(`unknown field "${k}" (known: ${ENTRY_KEYS.join(', ')})`);
  if (typeof o.id !== 'string' || !MODEL_ID.test(o.id)) fail('"id" is required: the provider\'s model id, without spaces');
  if (o.label !== undefined && (typeof o.label !== 'string' || !LABEL.test(o.label))) fail('"label" may use letters, digits and . _ : / @ -');
  if (o.provider !== undefined && !(o.provider === 'custom' || Object.hasOwn(PRESETS, String(o.provider)))) {
    fail(`unknown provider (known: ${Object.keys(PRESETS).join(', ')}, custom)`);
  }
  if (o.baseURL !== undefined) checkBaseURL(o.baseURL, fail);
  if (o.apiKeyEnv !== undefined && !(typeof o.apiKeyEnv === 'string' && KEY_ENV.test(o.apiKeyEnv))) {
    fail('"apiKeyEnv" must be the NAME of an env var ending in _API_KEY, e.g. "MY_HOST_API_KEY"');
  }
  if (o.price !== undefined) {
    if (!isObject(o.price)) fail('"price" must be an object');
    const { tiers, ...base } = o.price as Record<string, unknown>;
    checkRates(base, [], fail);
    if (tiers !== undefined) {
      if (!Array.isArray(tiers)) fail('price.tiers must be a list');
      for (const tier of tiers as unknown[]) {
        if (!isObject(tier) || !isRate(tier.above)) fail('each price tier needs "above" (prompt tokens) and its own rates');
        checkRates(tier as Record<string, unknown>, ['above'], fail);
      }
    }
  }
  if (o.extraBody !== undefined) {
    if (!isObject(o.extraBody)) fail('"extraBody" must be an object');
    for (const k of Object.keys(o.extraBody as object)) if (/^(api[-_]?key|authorization|key|token)$/i.test(k)) fail('"extraBody" must not carry a key');
  }
  if (o.headers !== undefined) {
    if (!isObject(o.headers)) fail('"headers" must be an object of strings');
    for (const [name, value] of Object.entries(o.headers as object)) {
      if (SECRET_NAME.test(name)) fail(`header "${name}" looks like a credential: use "apiKeyEnv" instead`);
      if (typeof value !== 'string') fail(`header "${name}" must be a string`);
    }
  }
  if (o.quirks !== undefined) {
    if (!isObject(o.quirks)) fail('"quirks" must be an object');
    const rules: Record<string, (v: unknown) => boolean> = {
      temperature: v => v === 'send' || v === 'omit',
      maxTokens: v => Number.isInteger(v) && (v as number) > 0,
      maxTokensParam: v => v === 'max_tokens' || v === 'max_completion_tokens',
      reasoning: v => v === 'echo' || v === 'strip',
      thinking: v => typeof v === 'boolean',
    };
    for (const [k, v] of Object.entries(o.quirks as object)) {
      if (!Object.hasOwn(rules, k)) fail(`unknown quirk "${k}" (known: ${Object.keys(rules).join(', ')})`);
      if (!rules[k]!(v)) fail(`bad value for quirk "${k}"`);
    }
  }
  return o as unknown as ModelEntry;
}

/** "openrouter/z-ai/glm" → openrouter + z-ai/glm. Only the first segment names the provider. */
export function splitName(name: string): { provider: string; id: string } | undefined {
  const slash = name.indexOf('/');
  const provider = name.slice(0, slash), id = name.slice(slash + 1);
  return slash > 0 && id && Object.hasOwn(PRESETS, provider) ? { provider, id } : undefined;
}

/** Which preset and model id an entry means. */
function target(e: ModelEntry): { provider: string; id: string } {
  if (e.provider) return { provider: e.provider, id: e.id };
  const alias = MODELS.find(m => m.label === (e.label ?? e.id));
  if (alias?.provider) return { provider: alias.provider, id: e.id };
  if (e.baseURL) return { provider: 'custom', id: e.id };
  const split = splitName(e.id);
  if (split) return split;
  throw new Error(`give a "provider" (${Object.keys(PRESETS).join(', ')}) or a "baseURL"`);
}

export function labelOf(e: ModelEntry): string {
  return e.label ?? (e.provider && e.provider !== 'custom' ? `${e.provider}/${e.id}` : e.id);
}

export function validateEntries(raw: unknown, file = MODELS_FILE): ModelEntry[] {
  if (!Array.isArray(raw)) throw new Error(`${file}: expected a list: [ { "provider": …, "id": … } ]`);
  const labels = new Set<string>();
  return raw.map((item, i) => {
    const fail = (m: string): never => { throw new Error(`${file}: entry ${i + 1}: ${m}`); };
    const e = checkEntry(item, fail);
    let provider = '';
    try { provider = target(e).provider; } catch (err) { fail((err as Error).message); }
    if (provider === 'custom' && !e.baseURL) fail('a custom model needs a "baseURL"');
    if (provider === 'anthropic' && e.quirks?.temperature === 'send') fail('the Anthropic API takes no temperature');
    if (labels.has(labelOf(e))) fail(`duplicate label "${labelOf(e)}"`);
    labels.add(labelOf(e));
    return e;
  });
}

/** The user's model file in `dir`, or nothing. */
export function loadModelsFile(dir: string): ModelEntry[] {
  const file = join(dir, MODELS_FILE);
  if (!existsSync(file)) return [];
  let raw: unknown;
  // The parser's own message quotes the file, so it is not passed on.
  try { raw = JSON.parse(readFileSync(file, 'utf8')); } catch { throw new Error(`${MODELS_FILE}: not valid JSON`); }
  return validateEntries(raw);
}

const host = (url: string) => new URL(url).hostname;

/** An entry (or a bare provider/id) merged over what harnesslab already knows about that model. */
function fromEntry(e: ModelEntry, label: string, today: Date): ResolvedModel {
  const t = target(e);
  const preset = Object.hasOwn(PRESETS, t.provider) ? PRESETS[t.provider]! : undefined;
  const alias = MODELS.find(m => m.label === label && m.id === t.id && m.provider === t.provider);
  const known = KNOWN_MODELS[`${t.provider}/${t.id}`];
  const baseURL = e.baseURL ?? preset?.baseURL;
  if (!baseURL) throw new Error(`model "${label}" needs a "baseURL"`);
  // A list price is only true at the provider's own address: a proxy or another region may charge differently.
  const atHome = !!preset && (t.provider === 'ollama' ? LOCAL_HOSTS.includes(host(baseURL)) : host(baseURL) === host(preset.baseURL));
  const builtin = atHome ? builtinPrice(t.provider, t.id, today) : undefined;
  // Merged, not replaced: adding one field must not silently switch DeepSeek's thinking back on.
  const extraBody = { ...known?.extraBody, ...alias?.extraBody, ...e.extraBody };
  const quirks: Quirks = { ...preset?.quirks, ...known?.quirks, ...e.quirks };
  return {
    label, id: t.id, baseURL, provider: t.provider, quirks,
    ...(e.apiKeyEnv && { apiKeyEnv: e.apiKeyEnv }),
    ...(e.headers && { headers: e.headers }),
    ...(Object.keys(extraBody).length && { extraBody }),
    ...(e.price ? { price: e.price, priceSource: MODELS_FILE } : builtin && { price: builtin.price, priceSource: builtin.source }),
  };
}

/** `--model name` → spec. The user's entry wins over everything built in. */
export function resolveModel(name: string, entries: ModelEntry[] = [], today = new Date()): ResolvedModel {
  const exact = entries.find(e => labelOf(e) === name);
  if (exact) return fromEntry(exact, name, today);
  const alias = MODELS.find(m => m.label === name);
  if (alias) {
    const preset = alias.provider ? PRESETS[alias.provider] : undefined;
    const quirks = { ...preset?.quirks, ...KNOWN_MODELS[`${alias.provider}/${alias.id}`]?.quirks, ...alias.quirks };
    return { priceSource: `built-in ${PRICES_CHECKED}`, ...alias, ...(preset && { quirks }) };
  }
  const split = splitName(name);
  if (split) {
    // The entry for this model under another label still applies: its price and settings are the user's.
    const same = entries.filter(e => { const t = target(e); return t.provider === split.provider && t.id === split.id; });
    if (same.length === 1) return fromEntry(same[0]!, labelOf(same[0]!), today);
    if (same.length > 1) throw new Error(`"${name}" matches several entries in ${MODELS_FILE}: use one of their labels (${same.map(labelOf).join(', ')})`);
    if (!LABEL.test(name)) throw new Error(`bad model name "${name}": letters, digits and . _ : / @ - only`);
    return fromEntry(split, name, today);
  }
  const known = [...MODELS.map(m => m.label), ...entries.map(labelOf)].filter((x, i, a) => a.indexOf(x) === i);
  throw new Error(`unknown model "${name}". Known: ${known.join(', ')}, or <provider>/<model-id> with provider one of ${Object.keys(PRESETS).join(', ')}`);
}
