import { CacheError } from './errors.js';
import { normalizeTags, isExpired } from './entry.js';

export const SNAPSHOT_VERSION = 1;

export function encodeSnapshot(entries, savedAt) {
  return JSON.stringify({
    version: SNAPSHOT_VERSION,
    savedAt,
    entries: entries.map((e) => ({ key: e.key, value: e.value, expiresAt: e.expiresAt, tags: e.tags })),
  });
}

export function decodeSnapshot(text, now) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new CacheError('invalid snapshot: not JSON', 'ESNAPSHOT');
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new CacheError('invalid snapshot: expected an object', 'ESNAPSHOT');
  }
  if (data.version !== SNAPSHOT_VERSION) {
    throw new CacheError(`unsupported snapshot version: ${data.version}`, 'ESNAPSHOT');
  }
  if (!Array.isArray(data.entries)) {
    throw new CacheError('invalid snapshot: entries must be an array', 'ESNAPSHOT');
  }
  const live = [];
  data.entries.forEach((raw, i) => {
    if (!raw || typeof raw.key !== 'string' || raw.key === '') {
      throw new CacheError(`invalid snapshot entry at index ${i}`, 'ESNAPSHOT');
    }
    const expiresAt = raw.expiresAt ?? null;
    if (expiresAt !== null && !Number.isFinite(expiresAt)) {
      throw new CacheError(`invalid snapshot entry at index ${i}`, 'ESNAPSHOT');
    }
    const entry = {
      key: raw.key,
      value: raw.value,
      tags: normalizeTags(raw.tags ?? []),
      storedAt: data.savedAt,
      expiresAt,
    };
    if (!isExpired(entry, now)) live.push(entry);
  });
  return live;
}
