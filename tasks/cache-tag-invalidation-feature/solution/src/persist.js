import { PersistError } from './errors.js';

// Dumps are JSON text so they can be written anywhere (disk, KV, a header...).
//
//   {"version":2,"createdAt":<ms>,"entries":[{"key":"a","value":1,"expiresAt":null,"tags":[]}, ...]}
//
// Version 1 dumps (written before tags existed, entries without "tags") are
// still accepted by load().
//
// Entries are listed least recently used first, so loading them in order
// restores the same recency.
export const DUMP_VERSION = 2;
const READABLE_VERSIONS = [1, 2];

export function dump(store) {
  return JSON.stringify({
    version: DUMP_VERSION,
    createdAt: store.now(),
    entries: store.entries().map((e) => ({ key: e.key, value: e.value, expiresAt: e.expiresAt, tags: e.tags })),
  });
}

function parseDump(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new PersistError('dump is not valid JSON');
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new PersistError('dump must be a JSON object');
  }
  if (!READABLE_VERSIONS.includes(data.version)) {
    throw new PersistError(`unsupported dump version: ${data.version}`);
  }
  if (!Array.isArray(data.entries)) {
    throw new PersistError('dump has no entries array');
  }
  return data;
}

function validTags(tags) {
  return Array.isArray(tags) && tags.every((t) => typeof t === 'string' && t.length > 0);
}

function validateEntry(raw, index, version) {
  const ok =
    raw !== null &&
    typeof raw === 'object' &&
    typeof raw.key === 'string' &&
    raw.key.length > 0 &&
    'value' in raw &&
    (raw.expiresAt === null || Number.isFinite(raw.expiresAt)) &&
    (version === 1 || validTags(raw.tags));
  if (!ok) throw new PersistError(`invalid entry at index ${index}`);
  return { key: raw.key, value: raw.value, expiresAt: raw.expiresAt, tags: version === 1 ? [] : raw.tags };
}

// Loads a dump into the store. Every entry is validated before anything is
// inserted, so a bad dump leaves the store untouched. Entries that have
// already expired (expiresAt <= now) are skipped. Returns the number of
// entries inserted.
export function load(store, text) {
  const data = parseDump(text);
  const entries = data.entries.map((raw, i) => validateEntry(raw, i, data.version));
  const now = store.now();
  let loaded = 0;
  for (const entry of entries) {
    if (entry.expiresAt !== null && entry.expiresAt <= now) continue;
    store.restoreEntry(entry.key, entry.value, entry.expiresAt, entry.tags);
    loaded++;
  }
  return loaded;
}

// Quick facts about a dump without loading it.
export function summarizeDump(text, now) {
  const data = parseDump(text);
  const entries = data.entries.map((raw, i) => validateEntry(raw, i, data.version));
  let live = 0;
  let expiring = 0;
  for (const entry of entries) {
    if (entry.expiresAt === null) {
      live++;
    } else if (entry.expiresAt > now) {
      live++;
      expiring++;
    }
  }
  return { version: data.version, createdAt: data.createdAt, total: entries.length, live, expiring };
}
