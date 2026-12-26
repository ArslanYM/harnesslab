import { DoublyLinkedList } from './linked-list.js';
import { TagIndex } from './tag-index.js';
import { CacheStats } from './stats.js';

function validateTtl(ttl) {
  if (ttl === null) return;
  if (!Number.isInteger(ttl) || ttl <= 0) {
    throw new RangeError(`invalid ttl: ${ttl}`);
  }
}

function validateTags(tags) {
  if (!Array.isArray(tags) || tags.some((t) => typeof t !== 'string' || t === '')) {
    throw new TypeError('tags must be an array of non-empty strings');
  }
}

// ResponseCache: LRU + TTL cache for gateway responses.
//
// Records are { key, value, expiresAt, tags } where expiresAt is an absolute
// time on the injected clock (`now()`), or null for "never expires". A record
// is expired once now() >= expiresAt.
export class ResponseCache {
  constructor({ maxEntries = 256, defaultTtl = 60_000, now = () => Date.now() } = {}) {
    if (!Number.isInteger(maxEntries) || maxEntries < 1) {
      throw new RangeError(`maxEntries must be a positive integer, got ${maxEntries}`);
    }
    validateTtl(defaultTtl);
    if (typeof now !== 'function') throw new TypeError('now must be a function');
    this.maxEntries = maxEntries;
    this.defaultTtl = defaultTtl;
    this.now = now;
    this.list = new DoublyLinkedList();
    this.nodes = new Map(); // key -> list node
    this.tags = new TagIndex();
    this.stats = new CacheStats();
  }

  get size() {
    return this.nodes.size;
  }

  #isExpired(record, at = this.now()) {
    return record.expiresAt !== null && at >= record.expiresAt;
  }

  #removeNode(node, statsField) {
    const { key } = node.value;
    this.list.unlink(node);
    this.nodes.delete(key);
    this.tags.remove(key);
    if (statsField) this.stats.count(statsField);
  }

  #liveNode(key) {
    const node = this.nodes.get(key);
    if (!node) return undefined;
    if (this.#isExpired(node.value)) {
      this.#removeNode(node, 'expirations');
      return undefined;
    }
    return node;
  }

  // An insert adds at most one entry, so at most one has to go.
  #evictOverflow() {
    if (this.nodes.size > this.maxEntries) {
      this.#removeNode(this.list.peekBack(), 'evictions');
    }
  }

  // Inserts or replaces a record and makes it the most recently used.
  #store(record) {
    const existing = this.nodes.get(record.key);
    if (existing) {
      existing.value = record;
      this.list.moveToFront(existing);
    } else {
      this.nodes.set(record.key, this.list.pushFront(record));
    }
    this.tags.add(record.key, record.tags);
    this.#evictOverflow();
  }

  get(key) {
    const node = this.#liveNode(key);
    if (!node) {
      this.stats.count('misses');
      return undefined;
    }
    this.list.moveToFront(node);
    this.stats.count('hits');
    return node.value.value;
  }

  // Read without changing recency or hit/miss stats.
  peek(key) {
    return this.#liveNode(key)?.value.value;
  }

  has(key) {
    return this.#liveNode(key) !== undefined;
  }

  set(key, value, { ttl = this.defaultTtl, tags = [] } = {}) {
    if (typeof key !== 'string' || key === '') throw new TypeError('key must be a non-empty string');
    validateTtl(ttl);
    validateTags(tags);
    const now = this.now();
    this.#store({ key, value, expiresAt: ttl === null ? null : now + ttl, tags: [...new Set(tags)].sort() });
    this.stats.count('sets');
    return this;
  }

  // Used by snapshot restore: the record keeps its absolute expiresAt and
  // does not count as a set.
  insertRecord(record) {
    validateTags(record.tags);
    this.#store({ key: record.key, value: record.value, expiresAt: record.expiresAt, tags: [...record.tags] });
  }

  delete(key) {
    const node = this.nodes.get(key);
    if (!node) return false;
    if (this.#isExpired(node.value)) {
      this.#removeNode(node, 'expirations');
      return false;
    }
    this.#removeNode(node, 'deletes');
    return true;
  }

  // Removes every live entry tagged `tag`; returns how many were removed.
  invalidate(tag) {
    const now = this.now();
    let removed = 0;
    for (const key of this.tags.keysFor(tag)) {
      const node = this.nodes.get(key);
      if (!node) continue;
      if (this.#isExpired(node.value, now)) {
        this.#removeNode(node, 'expirations');
        continue;
      }
      this.#removeNode(node, 'invalidations');
      removed++;
    }
    return removed;
  }

  tagsOf(key) {
    return this.#liveNode(key) ? this.tags.tagsFor(key) : undefined;
  }

  purgeExpired() {
    const now = this.now();
    let purged = 0;
    for (const record of this.list.toArrayReverse()) {
      if (this.#isExpired(record, now)) {
        this.#removeNode(this.nodes.get(record.key), 'expirations');
        purged++;
      }
    }
    return purged;
  }

  clear() {
    this.list.clear();
    this.nodes.clear();
    this.tags.clear();
  }

  // Live keys, most recently used first.
  keys() {
    const now = this.now();
    return this.list.toArray().filter((r) => !this.#isExpired(r, now)).map((r) => r.key);
  }

  // Live records, least recently used first (copies).
  records() {
    const now = this.now();
    return this.list
      .toArrayReverse()
      .filter((r) => !this.#isExpired(r, now))
      .map((r) => ({ key: r.key, value: r.value, expiresAt: r.expiresAt, tags: [...r.tags] }));
  }

  getStats() {
    return { ...this.stats.toJSON(), size: this.size };
  }
}
