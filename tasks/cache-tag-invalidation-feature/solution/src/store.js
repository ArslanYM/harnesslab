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
// with reason one of 'expired', 'evicted', 'deleted', 'cleared',
// 'invalidated'. Overwriting a key with set() does not call onEvict.
//
// Entries may carry tags; #tagIndex maps each tag to the keys carrying it and
// is kept in sync whenever an entry is added, replaced or removed.

function normalizeTags(tags) {
  if (tags === undefined) return [];
  if (!Array.isArray(tags) || tags.some((t) => typeof t !== 'string' || t.length === 0)) {
    throw new StoreError('tags must be an array of non-empty strings', 'EARG');
  }
  return [...new Set(tags)].sort();
}

export class MemoryStore {
  #entries = new Map(); // key -> { value, createdAt, expiresAt, tags }
  #tagIndex = new Map(); // tag -> Set of keys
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

  #index(key, tags) {
    for (const tag of tags) {
      let keys = this.#tagIndex.get(tag);
      if (!keys) {
        keys = new Set();
        this.#tagIndex.set(tag, keys);
      }
      keys.add(key);
    }
  }

  #unindex(key, tags) {
    for (const tag of tags) {
      const keys = this.#tagIndex.get(tag);
      if (!keys) continue;
      keys.delete(key);
      if (keys.size === 0) this.#tagIndex.delete(tag);
    }
  }

  // Replaces whatever is stored under key with entry, as most recently used.
  #put(key, entry) {
    const previous = this.#entries.get(key);
    if (previous !== undefined) {
      this.#unindex(key, previous.tags);
      this.#entries.delete(key);
    }
    this.#entries.set(key, entry);
    this.#index(key, entry.tags);
  }

  #remove(key, entry, reason) {
    this.#entries.delete(key);
    this.#unindex(key, entry.tags);
    if (reason === 'expired') this.#stats.increment('expired');
    else if (reason === 'invalidated') this.#stats.increment('invalidations');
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
  set(key, value, { ttl, tags } = {}) {
    validateKey(key);
    const effective = ttl === undefined ? this.#defaultTtl : ttl;
    validateTtl(effective, 'ttl');
    const normalized = normalizeTags(tags);
    const now = this.#clock.now();
    const entry = { value, createdAt: now, expiresAt: effective === null ? null : now + effective, tags: normalized };
    this.#put(key, entry);
    this.#stats.increment('writes');
    this.#enforceLimit();
    return this;
  }

  // Inserts an entry with an absolute expiry time, as the most recently used
  // entry. Used when loading dumps; does not count as a write.
  restoreEntry(key, value, expiresAt, tags = []) {
    validateKey(key);
    if (expiresAt !== null && !Number.isFinite(expiresAt)) {
      throw new StoreError('expiresAt must be a finite number or null', 'EARG');
    }
    const normalized = normalizeTags(tags);
    this.#put(key, { value, createdAt: this.#clock.now(), expiresAt, tags: normalized });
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
    this.#tagIndex.clear();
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
      out.push({ key, value: entry.value, createdAt: entry.createdAt, expiresAt: entry.expiresAt, tags: [...entry.tags] });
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

  // Sorted tags of the live entry, or undefined if there is none.
  tagsOf(key) {
    validateKey(key);
    const entry = this.#live(key);
    return entry === undefined ? undefined : [...entry.tags];
  }

  // Removes every entry carrying tag. Returns how many LIVE entries were
  // removed; entries that had already expired are removed as expirations.
  invalidateTag(tag) {
    if (typeof tag !== 'string' || tag.length === 0) {
      throw new StoreError('tag must be a non-empty string', 'EARG');
    }
    const keys = this.#tagIndex.get(tag);
    if (!keys) return 0;
    const now = this.#clock.now();
    let removed = 0;
    for (const key of [...keys]) {
      const entry = this.#entries.get(key);
      if (this.#isExpired(entry, now)) {
        this.#remove(key, entry, 'expired');
      } else {
        this.#remove(key, entry, 'invalidated');
        removed++;
      }
    }
    return removed;
  }

  // Sorted tags carried by at least one entry, after purging expired ones.
  tags() {
    this.purgeExpired();
    return [...this.#tagIndex.keys()].sort();
  }

  stats() {
    return { ...this.#stats.toJSON(), size: this.#entries.size, maxEntries: this.#maxEntries };
  }

  resetStats() {
    this.#stats.reset();
  }
}
