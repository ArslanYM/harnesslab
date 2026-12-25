// A small least-recently-used cache built on Map insertion order.

export class LRUCache {
  constructor(capacity, { now = Date.now, defaultTtl } = {}) {
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new RangeError('capacity must be a positive integer');
    }
    this.capacity = capacity;
    this.now = now;
    this.defaultTtl = defaultTtl;
    this.map = new Map(); // key -> { value, expiresAt }
  }

  get size() {
    return this.map.size;
  }

  #isExpired(entry) {
    return entry.expiresAt !== undefined && this.now() >= entry.expiresAt;
  }

  has(key) {
    const entry = this.map.get(key);
    if (!entry) return false;
    if (this.#isExpired(entry)) {
      this.map.delete(key);
      return false;
    }
    return true;
  }

  get(key) {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    this.map.delete(key);
    if (this.#isExpired(entry)) return undefined;
    // move to most-recently-used position
    this.map.set(key, entry);
    return entry.value;
  }

  set(key, value, { ttl } = {}) {
    const effective = ttl !== undefined ? ttl : this.defaultTtl;
    const expiresAt = effective !== undefined ? this.now() + effective : undefined;
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, { value, expiresAt });
    if (this.map.size > this.capacity) {
      const oldest = this.map.keys().next().value;
      this.map.delete(oldest);
    }
    return this;
  }

  delete(key) {
    return this.map.delete(key);
  }

  keys() {
    return [...this.map.keys()];
  }
}
