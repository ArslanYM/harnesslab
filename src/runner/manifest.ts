// What a bench ran on, kept in bench.json: enough to refuse a resume that would mix two setups in one table, and
// to report and export later without the model file. Never a key: only the NAME of its env var.
import type { ModelSpec, Price, Quirks } from '../types.ts';

export interface StoredModel {
  provider?: string;
  id: string;
  baseURL: string;
  apiKeyEnv?: string;
  headers?: Record<string, string>;
  extraBody?: Record<string, unknown>;
  quirks?: Quirks;
  temperature?: number;
  price: Price;
  priceSource?: string;
}

export function toStored({ label, ...spec }: ModelSpec): StoredModel {
  return spec;
}

export function fromStored(label: string, stored: StoredModel): ModelSpec {
  return { label, ...stored };
}

export function recordedSpec(specs: Record<string, StoredModel> | undefined, label: string): StoredModel | undefined {
  // hasOwn: a model may well be labelled "constructor".
  return specs && Object.hasOwn(specs, label) ? specs[label] : undefined;
}

/** JSON with object keys sorted, so key order never counts as a change. */
const canonical = (v: unknown): string => JSON.stringify(v, (_k, x) =>
  x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x) ?? '';

// What changes the model's answers. The price is pinned instead (see pinPrice), and apiKeyEnv is only a name.
const BEHAVIOUR = ['provider', 'id', 'baseURL', 'headers', 'extraBody', 'quirks', 'temperature'] as const;

/** The fields that differ between the recorded spec and today's. */
export function changedFields(recorded: StoredModel, now: ModelSpec): string[] {
  return BEHAVIOUR.filter(f => canonical(recorded[f] ?? {}) !== canonical(now[f] ?? {}));
}

export const samePrice = (a: Price, b: Price): boolean => canonical(a) === canonical(b);

/** A resumed bench keeps the price it started with, so $/task never mixes two price lists. */
export function pinPrice<T extends object>(model: T, recorded: StoredModel): T & Pick<ModelSpec, 'price' | 'priceSource'> {
  return { ...model, price: recorded.price, priceSource: recorded.priceSource };
}
