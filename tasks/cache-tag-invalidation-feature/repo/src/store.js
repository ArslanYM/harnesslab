import { StoreError, validateKey, validateTtl } from './errors.js';
import { StatsRecorder } from './stats.js';
import { systemClock } from './clock.js';

// MemoryStore: a bounded key/value store with LRU eviction and per-entry TTL.
//
// Recency is tracked through Map insertion order: the first key in #entries is
// the least recently used one, the last key the most recently used. Reading a
// live entry with get() re-inserts it at the end.
//
// onEvict(key, value, reason) is called whenever an entry leaves the store,
// with reason one of 'expired', 'evicted', 'deleted', 'cleared'. Overwriting
// a key with set() does not call onEvict.
export class MemoryStore {
  #entries = new Map(); // key -> { value, createdAt, expiresAt }
  #maxEntries;
  #defaultTtl;
  #clock;
  #onEvict;
  #stats = new StatsRecorder();

  constructor({ maxEntries = 1000, defaultTtl = null, clock = systemClock, onEvict = null } = {}) {
    if (!Number.isInteger(maxEntries) || maxEntries <= 0) {
      throw new StoreError('maxEntries must be a positive integer', 'EARG');
    }
    validateTtl(defaultTtl, 'defaultTtl');
    if (!clock || typeof clock.now !== 'function') {
      throw new StoreError('clock must have a now() method', 'EARG');
    }
    if (onEvict !== null && typeof onEvict !== 'function') {
      throw new StoreError('onEvict must be a function', 'EARG');
    }
    this.#maxEntries = maxEntries;
    this.#defaultTtl = defaultTtl;
    this.#clock = clock;
    this.#onEvict = onEvict;
  }

  get size() {
    return this.#entries.size;
  }

  get maxEntries() {
    return this.#maxEntries;
  }

  now() {
    return this.#clock.now();
  }

  #isExpired(entry, now = this.#clock.now()) {
    return entry.expiresAt !== null && entry.expiresAt <= now;
  }

  #remove(key, entry, reason) {
    this.#entries.delete(key);
    if (reason === 'expired') this.#stats.increment('expired');
    else if (reason === 'evicted') this.#stats.increment('evictions');
    else if (reason === 'deleted') this.#stats.increment('deletes');
    if (this.#onEvict) this.#onEvict(key, entry.value, reason);
  }

  // Returns the live entry for key, removing it first if it has expired.
  #live(key) {
    const entry = this.#entries.get(key);
    if (entry === undefined) return undefined;
    if (this.#isExpired(entry)) {
      this.#remove(key, entry, 'expired');
      return undefined;
    }
    return entry;
  }

  #touch(key, entry) {
    this.#entries.delete(key);
    this.#entries.set(key, entry);
  }

  // When over capacity, expired entries are dropped first (oldest first),
  // then the least recently used live entries.
  #enforceLimit() {
    if (this.#entries.size <= this.#maxEntries) return;
    const now = this.#clock.now();
    for (const [key, entry] of [...this.#entries]) {
      if (this.#entries.size <= this.#maxEntries) return;
      if (this.#isExpired(entry, now)) this.#remove(key, entry, 'expired');
    }
    while (this.#entries.size > this.#maxEntries) {
      const [key, entry] = this.#entries.entries().next().value;
      this.#remove(key, entry, 'evicted');
    }
  }

  get(key) {
    validateKey(key);
    const entry = this.#live(key);
    if (entry === undefined) {
      this.#stats.increment('misses');
      return undefined;
    }
    this.#touch(key, entry);
    this.#stats.increment('hits');
    return entry.value;
  }

  // Reads without updating recency or hit/miss counters.
  peek(key) {
    validateKey(key);
    return this.#live(key)?.value;
  }

  has(key) {
    validateKey(key);
    return this.#live(key) !== undefined;
  }

  // ttl: undefined -> use defaultTtl; null -> never expires; n -> n ms.
  set(key, value, { ttl } = {}) {
    validateKey(key);
    const effective = ttl === undefined ? this.#defaultTtl : ttl;
    validateTtl(effective, 'ttl');
    const now = this.#clock.now();
    const entry = { value, createdAt: now, expiresAt: effective === null ? null : now + effective };
    this.#entries.delete(key);
    this.#entries.set(key, entry);
    this.#stats.increment('writes');
    this.#enforceLimit();
    return this;
  }

  // Inserts an entry with an absolute expiry time, as the most recently used
  // entry. Used when loading dumps; does not count as a write.
  restoreEntry(key, value, expiresAt) {
    validateKey(key);
    if (expiresAt !== null && !Number.isFinite(expiresAt)) {
      throw new StoreError('expiresAt must be a finite number or null', 'EARG');
    }
    this.#entries.delete(key);
    this.#entries.set(key, { value, createdAt: this.#clock.now(), expiresAt });
    this.#enforceLimit();
  }

  delete(key) {
    validateKey(key);
    const entry = this.#entries.get(key);
    if (entry === undefined) return false;
    if (this.#isExpired(entry)) {
      this.#remove(key, entry, 'expired');
      return false;
    }
    this.#remove(key, entry, 'deleted');
    return true;
  }

  clear() {
    const removed = [...this.#entries];
    this.#entries.clear();
    if (this.#onEvict) {
      for (const [key, entry] of removed) this.#onEvict(key, entry.value, 'cleared');
    }
    return removed.length;
  }

  purgeExpired() {
    const now = this.#clock.now();
    let purged = 0;
    for (const [key, entry] of [...this.#entries]) {
      if (this.#isExpired(entry, now)) {
        this.#remove(key, entry, 'expired');
        purged++;
      }
    }
    return purged;
  }

  // Live keys, least recently used first. Does not remove anything.
  keys() {
    const now = this.#clock.now();
    const out = [];
    for (const [key, entry] of this.#entries) {
      if (!this.#isExpired(entry, now)) out.push(key);
    }
    return out;
  }

  // Live entries as plain objects, least recently used first.
  entries() {
    const now = this.#clock.now();
    const out = [];
    for (const [key, entry] of this.#entries) {
      if (this.#isExpired(entry, now)) continue;
      out.push({ key, value: entry.value, createdAt: entry.createdAt, expiresAt: entry.expiresAt });
    }
    return out;
  }

  // Remaining lifetime in ms, null if the entry never expires, undefined if
  // there is no live entry.
  ttlOf(key) {
    validateKey(key);
    const entry = this.#live(key);
    if (entry === undefined) return undefined;
    if (entry.expiresAt === null) return null;
    return entry.expiresAt - this.#clock.now();
  }

  stats() {
    return { ...this.#stats.toJSON(), size: this.#entries.size, maxEntries: this.#maxEntries };
  }

  resetStats() {
    this.#stats.reset();
  }
}
