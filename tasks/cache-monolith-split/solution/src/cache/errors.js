// Error type and argument validation shared by all cache modules.

export class CacheError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'CacheError';
    this.code = code;
  }
}

export function assertKey(key) {
  if (typeof key !== 'string' || key.length === 0) {
    throw new CacheError('cache key must be a non-empty string', 'EKEY');
  }
}

export function assertTtl(ttl) {
  if (ttl === undefined) return;
  if (!Number.isInteger(ttl) || ttl <= 0) {
    throw new CacheError(`invalid ttl: ${ttl}`, 'ETTL');
  }
}

export function assertCapacity(capacity) {
  if (!Number.isInteger(capacity) || capacity < 1) {
    throw new CacheError(`capacity must be a positive integer, got ${capacity}`, 'ECAPACITY');
  }
}
