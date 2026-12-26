import { CacheError, assertKey, assertTtl, assertCapacity } from './errors.js';
import { createEntry, isExpired, remainingTtl } from './entry.js';
import { LruList } from './lru-list.js';
import { TagIndex } from './tag-index.js';
import { CacheStats } from './stats.js';
import { encodeSnapshot, decodeSnapshot } from './snapshot.js';

export class Cache {
  #list = new LruList();
  #map = new Map();
  #tags = new TagIndex();
  #stats = new CacheStats();
  #capacity;
  #defaultTtl;
  #now;
  #onEvict;

  constructor({ capacity = 100, defaultTtl, now = Date.now, onEvict } = {}) {
    assertCapacity(capacity);
    assertTtl(defaultTtl);
    if (typeof now !== 'function') {
      throw new CacheError('now must be a function', 'ECLOCK');
    }
    this.#capacity = capacity;
    this.#defaultTtl = defaultTtl;
    this.#now = now;
    this.#onEvict = onEvict;
  }

  get capacity() {
    return this.#capacity;
  }

  get size() {
    return this.#map.size;
  }

  #drop(node, reason) {
    const { entry } = node;
    this.#list.remove(node);
    this.#map.delete(entry.key);
    this.#tags.remove(entry.key, entry.tags);
    if (reason === 'evicted') this.#stats.record('evictions');
    else if (reason === 'expired') this.#stats.record('expirations');
    else if (reason === 'invalidated') this.#stats.record('invalidations');
    else if (reason === 'deleted') this.#stats.record('deletes');
    if (this.#onEvict) this.#onEvict(entry.key, entry.value, reason);
  }

  #lookup(key) {
    const node = this.#map.get(key);
    if (!node) return undefined;
    if (isExpired(node.entry, this.#now())) {
      this.#drop(node, 'expired');
      return undefined;
    }
    return node;
  }

  // Over capacity: drop the least recently used entry. If it happens to be
  // expired already it is reported as an expiration rather than an eviction.
  #shrink() {
    while (this.#map.size > this.#capacity) {
      const node = this.#list.tail;
      this.#drop(node, isExpired(node.entry, this.#now()) ? 'expired' : 'evicted');
    }
  }

  #insert(entry) {
    const existing = this.#map.get(entry.key);
    if (existing) {
      this.#tags.remove(entry.key, existing.entry.tags);
      existing.entry = entry;
      this.#list.moveToFront(existing);
    } else {
      this.#map.set(entry.key, this.#list.unshift(entry));
      this.#shrink();
    }
    this.#tags.add(entry.key, entry.tags);
  }

  get(key) {
    assertKey(key);
    const node = this.#lookup(key);
    if (!node) {
      this.#stats.record('misses');
      return undefined;
    }
    this.#list.moveToFront(node);
    this.#stats.record('hits');
    return node.entry.value;
  }

  // Like get() but does not touch recency or hit/miss counters.
  peek(key) {
    assertKey(key);
    const node = this.#lookup(key);
    return node ? node.entry.value : undefined;
  }

  has(key) {
    assertKey(key);
    return this.#lookup(key) !== undefined;
  }

  set(key, value, options = {}) {
    assertKey(key);
    const ttl = options.ttl ?? this.#defaultTtl;
    const entry = createEntry(key, value, { ttl, tags: options.tags }, this.#now());
    this.#insert(entry);
    this.#stats.record('sets');
    return this;
  }

  delete(key) {
    assertKey(key);
    const node = this.#map.get(key);
    if (!node) return false;
    const expired = isExpired(node.entry, this.#now());
    this.#drop(node, expired ? 'expired' : 'deleted');
    return !expired;
  }

  clear() {
    const entries = [...this.#list.entriesReverse()];
    this.#list.clear();
    this.#map.clear();
    this.#tags.clear();
    if (this.#onEvict) {
      for (const entry of entries) this.#onEvict(entry.key, entry.value, 'cleared');
    }
  }

  invalidateTag(tag) {
    if (typeof tag !== 'string' || tag.length === 0) {
      throw new CacheError('tag must be a non-empty string', 'ETAGS');
    }
    const now = this.#now();
    let removed = 0;
    for (const key of this.#tags.keysFor(tag)) {
      const node = this.#map.get(key);
      if (isExpired(node.entry, now)) {
        this.#drop(node, 'expired');
        continue;
      }
      this.#drop(node, 'invalidated');
      removed++;
    }
    return removed;
  }

  tags() {
    return this.#tags.tags();
  }

  prune() {
    const now = this.#now();
    const expired = [];
    for (let node = this.#list.tail; node; node = node.prev) {
      if (isExpired(node.entry, now)) expired.push(node);
    }
    for (const node of expired) this.#drop(node, 'expired');
    return expired.length;
  }

  // Live keys, most recently used first. Does not remove expired entries.
  keys() {
    const now = this.#now();
    return [...this.#list.entries()].filter((e) => !isExpired(e, now)).map((e) => e.key);
  }

  ttl(key) {
    assertKey(key);
    const node = this.#lookup(key);
    if (!node) return undefined;
    return remainingTtl(node.entry, this.#now());
  }

  stats() {
    return { ...this.#stats.snapshot(), size: this.size, capacity: this.#capacity };
  }

  resetStats() {
    this.#stats.reset();
  }

  serialize() {
    const now = this.#now();
    const entries = [...this.#list.entriesReverse()].filter((e) => !isExpired(e, now));
    return encodeSnapshot(entries, now);
  }

  static restore(text, options = {}) {
    const cache = new Cache(options);
    for (const entry of decodeSnapshot(text, cache.#now())) cache.#insert(entry);
    return cache;
  }
}
