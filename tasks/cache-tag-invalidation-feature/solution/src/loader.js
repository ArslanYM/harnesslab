import { StoreError } from './errors.js';

// Read-through loader: get(key) returns the cached value or calls
// fetch(key), stores the result and returns it. Concurrent misses for the
// same key share one fetch. `undefined` results and failures are not cached.
// `tags` is an array, or a function (key, value) => array, applied to every
// value the loader stores.
export function createLoader(store, fetch, { ttl, tags } = {}) {
  if (!store || typeof store.get !== 'function' || typeof store.set !== 'function') {
    throw new StoreError('createLoader needs a store', 'EARG');
  }
  if (typeof fetch !== 'function') {
    throw new StoreError('createLoader needs a fetch function', 'EARG');
  }

  if (tags !== undefined && !Array.isArray(tags) && typeof tags !== 'function') {
    throw new StoreError('tags must be an array or a function', 'EARG');
  }

  const inflight = new Map();
  const counters = { loads: 0, failures: 0, coalesced: 0 };

  function save(key, value) {
    const options = ttl === undefined ? {} : { ttl };
    if (tags !== undefined) options.tags = typeof tags === 'function' ? tags(key, value) : tags;
    store.set(key, value, options);
  }

  function get(key) {
    const cached = store.get(key);
    if (cached !== undefined) return Promise.resolve(cached);
    const pending = inflight.get(key);
    if (pending) {
      counters.coalesced++;
      return pending;
    }
    counters.loads++;
    const promise = Promise.resolve()
      .then(() => fetch(key))
      .then(
        (value) => {
          if (value !== undefined) save(key, value);
          return value;
        },
        (err) => {
          counters.failures++;
          throw err;
        },
      )
      .finally(() => {
        inflight.delete(key);
      });
    inflight.set(key, promise);
    return promise;
  }

  function getMany(keys) {
    return Promise.all(keys.map((key) => get(key)));
  }

  // Put a known value in the cache without fetching.
  function prime(key, value) {
    if (value === undefined) {
      throw new StoreError('cannot prime undefined', 'EARG');
    }
    save(key, value);
  }

  // Drop the cached value and fetch it again.
  function refresh(key) {
    store.delete(key);
    return get(key);
  }

  return {
    get,
    getMany,
    prime,
    refresh,
    invalidateTag: (tag) => store.invalidateTag(tag),
    stats: () => ({ ...counters, inflight: inflight.size }),
  };
}
