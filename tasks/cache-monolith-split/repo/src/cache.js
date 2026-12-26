// In-memory cache: LRU eviction, per-entry TTL, tag invalidation, hit/miss
// statistics and JSON snapshots. Time is always read through the injected
// `now()` clock so callers (and tests) control expiry deterministically.

export const SNAPSHOT_VERSION = 1;

export class CacheError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'CacheError';
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

function assertKey(key) {
  if (typeof key !== 'string' || key.length === 0) {
    throw new CacheError('cache key must be a non-empty string', 'EKEY');
  }
}

function assertTtl(ttl) {
  if (ttl === undefined) return;
  if (!Number.isInteger(ttl) || ttl <= 0) {
    throw new CacheError(`invalid ttl: ${ttl}`, 'ETTL');
  }
}

function assertCapacity(capacity) {
  if (!Number.isInteger(capacity) || capacity < 1) {
    throw new CacheError(`capacity must be a positive integer, got ${capacity}`, 'ECAPACITY');
  }
}

// ---------------------------------------------------------------------------
// Entries
// ---------------------------------------------------------------------------

function normalizeTags(tags) {
  if (tags === undefined) return [];
  if (!Array.isArray(tags) || tags.some((t) => typeof t !== 'string' || t.length === 0)) {
    throw new CacheError('tags must be an array of non-empty strings', 'ETAGS');
  }
  return [...new Set(tags)].sort();
}

function createEntry(key, value, { ttl, tags } = {}, now) {
  assertTtl(ttl);
  return {
    key,
    value,
    tags: normalizeTags(tags),
    storedAt: now,
    expiresAt: ttl === undefined ? null : now + ttl,
  };
}

function isExpired(entry, now) {
  return entry.expiresAt !== null && now >= entry.expiresAt;
}

function remainingTtl(entry, now) {
  if (entry.expiresAt === null) return Infinity;
  return Math.max(0, entry.expiresAt - now);
}

// ---------------------------------------------------------------------------
// Doubly linked list ordered from most recently used (head) to least (tail)
// ---------------------------------------------------------------------------

class LruList {
  constructor() {
    this.head = null;
    this.tail = null;
    this.size = 0;
  }

  unshift(entry) {
    const node = { entry, prev: null, next: this.head };
    if (this.head) this.head.prev = node;
    this.head = node;
    if (!this.tail) this.tail = node;
    this.size++;
    return node;
  }

  remove(node) {
    if (node.prev) node.prev.next = node.next;
    else this.head = node.next;
    if (node.next) node.next.prev = node.prev;
    else this.tail = node.prev;
    node.prev = null;
    node.next = null;
    this.size--;
  }

  moveToFront(node) {
    if (node === this.head) return;
    this.remove(node);
    node.next = this.head;
    if (this.head) this.head.prev = node;
    this.head = node;
    if (!this.tail) this.tail = node;
    this.size++;
  }

  pop() {
    const node = this.tail;
    if (!node) return null;
    this.remove(node);
    return node;
  }

  clear() {
    this.head = null;
    this.tail = null;
    this.size = 0;
  }

  // Most recently used first.
  *entries() {
    for (let node = this.head; node; node = node.next) yield node.entry;
  }

  // Least recently used first.
  *entriesReverse() {
    for (let node = this.tail; node; node = node.prev) yield node.entry;
  }
}

// ---------------------------------------------------------------------------
// Tag index: tag -> set of keys
// ---------------------------------------------------------------------------

class TagIndex {
  constructor() {
    this.byTag = new Map();
  }

  add(key, tags) {
    for (const tag of tags) {
      let keys = this.byTag.get(tag);
      if (!keys) {
        keys = new Set();
        this.byTag.set(tag, keys);
      }
      keys.add(key);
    }
  }

  remove(key, tags) {
    for (const tag of tags) {
      const keys = this.byTag.get(tag);
      if (!keys) continue;
      keys.delete(key);
      if (keys.size === 0) this.byTag.delete(tag);
    }
  }

  keysFor(tag) {
    return [...(this.byTag.get(tag) ?? [])];
  }

  tags() {
    return [...this.byTag.keys()].sort();
  }

  clear() {
    this.byTag.clear();
  }
}

// ---------------------------------------------------------------------------
// Statistics
// ---------------------------------------------------------------------------

const STAT_NAMES = ['hits', 'misses', 'sets', 'deletes', 'evictions', 'expirations', 'invalidations'];

class CacheStats {
  constructor() {
    this.reset();
  }

  reset() {
    for (const name of STAT_NAMES) this[name] = 0;
  }

  record(name, amount = 1) {
    if (!STAT_NAMES.includes(name)) {
      throw new CacheError(`unknown stat: ${name}`, 'ESTAT');
    }
    this[name] += amount;
  }

  hitRate() {
    const lookups = this.hits + this.misses;
    if (lookups === 0) return 0;
    return Math.round((this.hits / lookups) * 10000) / 10000;
  }

  snapshot() {
    const out = {};
    for (const name of STAT_NAMES) out[name] = this[name];
    out.hitRate = this.hitRate();
    return out;
  }
}

// ---------------------------------------------------------------------------
// Snapshots
// ---------------------------------------------------------------------------

function encodeSnapshot(entries, savedAt) {
  return JSON.stringify({
    version: SNAPSHOT_VERSION,
    savedAt,
    entries: entries.map((e) => ({ key: e.key, value: e.value, expiresAt: e.expiresAt, tags: e.tags })),
  });
}

function decodeSnapshot(text, now) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new CacheError('invalid snapshot: not JSON', 'ESNAPSHOT');
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new CacheError('invalid snapshot: expected an object', 'ESNAPSHOT');
  }
  if (data.version !== SNAPSHOT_VERSION) {
    throw new CacheError(`unsupported snapshot version: ${data.version}`, 'ESNAPSHOT');
  }
  if (!Array.isArray(data.entries)) {
    throw new CacheError('invalid snapshot: entries must be an array', 'ESNAPSHOT');
  }
  const live = [];
  data.entries.forEach((raw, i) => {
    if (!raw || typeof raw.key !== 'string' || raw.key === '') {
      throw new CacheError(`invalid snapshot entry at index ${i}`, 'ESNAPSHOT');
    }
    const expiresAt = raw.expiresAt ?? null;
    if (expiresAt !== null && !Number.isFinite(expiresAt)) {
      throw new CacheError(`invalid snapshot entry at index ${i}`, 'ESNAPSHOT');
    }
    const entry = {
      key: raw.key,
      value: raw.value,
      tags: normalizeTags(raw.tags ?? []),
      storedAt: data.savedAt,
      expiresAt,
    };
    if (!isExpired(entry, now)) live.push(entry);
  });
  return live;
}

// ---------------------------------------------------------------------------
// Cache
// ---------------------------------------------------------------------------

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
