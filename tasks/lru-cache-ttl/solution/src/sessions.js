import { LRUCache } from './lru.js';

export function createSessionStore({ capacity = 1000, ttlMs, now = Date.now } = {}) {
  const cache = new LRUCache(capacity, { now });
  return {
    save(id, data) {
      cache.set(id, data, { ttl: ttlMs });
    },
    load(id) {
      return cache.get(id);
    },
    destroy(id) {
      return cache.delete(id);
    },
  };
}
