import { LRUCache } from './lru.js';

export function createSessionStore({ capacity = 1000 } = {}) {
  const cache = new LRUCache(capacity);
  return {
    save(id, data) {
      cache.set(id, data);
    },
    load(id) {
      return cache.get(id);
    },
    destroy(id) {
      return cache.delete(id);
    },
  };
}
