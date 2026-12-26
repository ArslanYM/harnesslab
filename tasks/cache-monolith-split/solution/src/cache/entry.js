import { CacheError, assertTtl } from './errors.js';

export function normalizeTags(tags) {
  if (tags === undefined) return [];
  if (!Array.isArray(tags) || tags.some((t) => typeof t !== 'string' || t.length === 0)) {
    throw new CacheError('tags must be an array of non-empty strings', 'ETAGS');
  }
  return [...new Set(tags)].sort();
}

export function createEntry(key, value, { ttl, tags } = {}, now) {
  assertTtl(ttl);
  return {
    key,
    value,
    tags: normalizeTags(tags),
    storedAt: now,
    expiresAt: ttl === undefined ? null : now + ttl,
  };
}

export function isExpired(entry, now) {
  return entry.expiresAt !== null && now >= entry.expiresAt;
}

export function remainingTtl(entry, now) {
  if (entry.expiresAt === null) return Infinity;
  return Math.max(0, entry.expiresAt - now);
}
