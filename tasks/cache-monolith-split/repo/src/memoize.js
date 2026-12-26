import { Cache, CacheError } from './cache.js';

function defaultKey(...args) {
  return JSON.stringify(args);
}

// Wrap an async function so results are cached. Concurrent calls with the same
// key share one in-flight promise; rejected calls are not cached.
export function memoizeAsync(fn, { cache = new Cache(), keyFn = defaultKey, ttl, tags } = {}) {
  if (typeof fn !== 'function') {
    throw new CacheError('memoizeAsync expects a function', 'EARG');
  }
  if (typeof keyFn !== 'function') {
    throw new CacheError('keyFn must be a function', 'EARG');
  }
  const inflight = new Map();

  function tagsFor(args, value) {
    if (typeof tags === 'function') return tags(...args, value);
    return tags;
  }

  async function memoized(...args) {
    const key = keyFn(...args);
    if (cache.has(key)) return cache.get(key);
    if (inflight.has(key)) return inflight.get(key);
    const promise = Promise.resolve()
      .then(() => fn(...args))
      .then((value) => {
        cache.set(key, value, { ttl, tags: tagsFor(args, value) });
        return value;
      })
      .finally(() => {
        inflight.delete(key);
      });
    inflight.set(key, promise);
    return promise;
  }

  memoized.cache = cache;
  memoized.invalidate = (...args) => cache.delete(keyFn(...args));
  memoized.invalidateTag = (tag) => cache.invalidateTag(tag);
  memoized.pending = () => inflight.size;
  return memoized;
}

// Synchronous variant for pure functions.
export function memoize(fn, { cache = new Cache(), keyFn = defaultKey, ttl } = {}) {
  if (typeof fn !== 'function') {
    throw new CacheError('memoize expects a function', 'EARG');
  }
  function memoized(...args) {
    const key = keyFn(...args);
    if (cache.has(key)) return cache.get(key);
    const value = fn(...args);
    cache.set(key, value, { ttl });
    return value;
  }
  memoized.cache = cache;
  return memoized;
}
