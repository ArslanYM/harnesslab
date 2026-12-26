import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as entryPoint from '../src/cache.js';
import { Cache as CoreCache } from '../src/cache/cache.js';
import { CacheError, assertKey, assertTtl, assertCapacity } from '../src/cache/errors.js';
import { normalizeTags, createEntry, isExpired, remainingTtl } from '../src/cache/entry.js';
import { LruList } from '../src/cache/lru-list.js';
import { TagIndex } from '../src/cache/tag-index.js';
import { STAT_NAMES, CacheStats } from '../src/cache/stats.js';
import { SNAPSHOT_VERSION, encodeSnapshot, decodeSnapshot } from '../src/cache/snapshot.js';
import { memoizeAsync } from '../src/memoize.js';
import { createResponseCache } from '../src/http-cache.js';

const { Cache } = entryPoint;

function clock(start = 0) {
  let t = start;
  const now = () => t;
  now.advance = (ms) => { t += ms; };
  return now;
}

function throwsCode(fn, code, message) {
  assert.throws(fn, (err) => {
    assert.ok(err instanceof CacheError, `expected CacheError, got ${err}`);
    assert.equal(err.name, 'CacheError');
    assert.equal(err.code, code);
    if (message !== undefined) assert.equal(err.message, message);
    return true;
  });
}

test('entry point re-exports the exact same bindings', () => {
  assert.equal(Cache, CoreCache);
  assert.equal(entryPoint.CacheError, CacheError);
  assert.equal(entryPoint.SNAPSHOT_VERSION, 1);
  assert.equal(SNAPSHOT_VERSION, 1);
  assert.deepEqual(Object.keys(entryPoint).sort(), ['Cache', 'CacheError', 'SNAPSHOT_VERSION']);
});

test('src/cache.js defines nothing itself and new modules do not import it', async () => {
  const raw = await readFile(new URL('../src/cache.js', import.meta.url), 'utf8');
  const src = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(src, /\bclass\s/);
  assert.doesNotMatch(src, /\bfunction\b/);
  assert.doesNotMatch(src, /\b(const|let|var)\s/);
  for (const f of ['errors', 'entry', 'lru-list', 'tag-index', 'stats', 'snapshot', 'cache']) {
    const mod = await readFile(new URL(`../src/cache/${f}.js`, import.meta.url), 'utf8');
    assert.doesNotMatch(mod, /from\s+['"]\.\.\/cache(\.js)?['"]/, `${f}.js imports src/cache.js`);
  }
});

test('errors.js validators', () => {
  const e = new CacheError('boom', 'EX');
  assert.ok(e instanceof Error);
  assert.equal(e.code, 'EX');
  assertKey('k');
  throwsCode(() => assertKey(''), 'EKEY', 'cache key must be a non-empty string');
  throwsCode(() => assertKey(5), 'EKEY');
  assertTtl(undefined);
  assertTtl(1);
  throwsCode(() => assertTtl(0), 'ETTL', 'invalid ttl: 0');
  throwsCode(() => assertTtl(1.5), 'ETTL', 'invalid ttl: 1.5');
  throwsCode(() => assertTtl(null), 'ETTL', 'invalid ttl: null');
  assertCapacity(1);
  throwsCode(() => assertCapacity(0), 'ECAPACITY', 'capacity must be a positive integer, got 0');
});

test('entry.js helpers', () => {
  const e = createEntry('k', 1, { ttl: 10, tags: ['b', 'a', 'b'] }, 100);
  assert.deepEqual(e, { key: 'k', value: 1, tags: ['a', 'b'], storedAt: 100, expiresAt: 110 });
  assert.equal(isExpired(e, 109), false);
  assert.equal(isExpired(e, 110), true);
  assert.equal(remainingTtl(e, 104), 6);
  assert.equal(remainingTtl(e, 500), 0);
  const forever = createEntry('f', 2, {}, 5);
  assert.equal(forever.expiresAt, null);
  assert.deepEqual(forever.tags, []);
  assert.equal(isExpired(forever, 1e15), false);
  assert.equal(remainingTtl(forever, 0), Infinity);
  assert.deepEqual(normalizeTags(undefined), []);
  throwsCode(() => normalizeTags(['ok', '']), 'ETAGS', 'tags must be an array of non-empty strings');
  throwsCode(() => normalizeTags('x'), 'ETAGS');
  throwsCode(() => createEntry('k', 1, { ttl: -1 }, 0), 'ETTL', 'invalid ttl: -1');
});

test('LruList keeps MRU-to-LRU order', () => {
  const list = new LruList();
  const a = list.unshift({ key: 'a' });
  const b = list.unshift({ key: 'b' });
  const c = list.unshift({ key: 'c' });
  assert.equal(list.size, 3);
  assert.deepEqual([...list.entries()].map((e) => e.key), ['c', 'b', 'a']);
  list.moveToFront(a);
  assert.deepEqual([...list.entries()].map((e) => e.key), ['a', 'c', 'b']);
  assert.deepEqual([...list.entriesReverse()].map((e) => e.key), ['b', 'c', 'a']);
  assert.equal(list.size, 3);
  assert.equal(list.pop(), b);
  list.remove(c);
  assert.equal(list.head, a);
  assert.equal(list.tail, a);
  assert.equal(list.size, 1);
  list.clear();
  assert.equal(list.pop(), null);
  assert.equal(list.size, 0);
});

test('TagIndex add/remove/keysFor/tags', () => {
  const idx = new TagIndex();
  idx.add('k1', ['x', 'y']);
  idx.add('k2', ['y']);
  assert.deepEqual(idx.keysFor('y').sort(), ['k1', 'k2']);
  assert.deepEqual(idx.keysFor('nope'), []);
  assert.deepEqual(idx.tags(), ['x', 'y']);
  idx.remove('k1', ['x', 'y', 'zzz']);
  assert.deepEqual(idx.tags(), ['y']);
  assert.deepEqual(idx.keysFor('y'), ['k2']);
  idx.clear();
  assert.deepEqual(idx.tags(), []);
});

test('CacheStats counters, hitRate and errors', () => {
  assert.deepEqual(STAT_NAMES, ['hits', 'misses', 'sets', 'deletes', 'evictions', 'expirations', 'invalidations']);
  const s = new CacheStats();
  assert.equal(s.hitRate(), 0);
  s.record('hits', 2);
  s.record('misses');
  assert.deepEqual(s.snapshot(), {
    hits: 2, misses: 1, sets: 0, deletes: 0, evictions: 0, expirations: 0, invalidations: 0, hitRate: 0.6667,
  });
  throwsCode(() => s.record('bogus'), 'ESTAT', 'unknown stat: bogus');
  s.reset();
  assert.equal(s.hits, 0);
  assert.equal(s.snapshot().hitRate, 0);
});

test('encodeSnapshot / decodeSnapshot', () => {
  const text = encodeSnapshot([
    { key: 'a', value: 1, expiresAt: null, tags: [], storedAt: 0 },
    { key: 'b', value: { x: 1 }, expiresAt: 50, tags: ['t'], storedAt: 0 },
  ], 7);
  assert.equal(text, '{"version":1,"savedAt":7,"entries":[{"key":"a","value":1,"expiresAt":null,"tags":[]},{"key":"b","value":{"x":1},"expiresAt":50,"tags":["t"]}]}');
  assert.deepEqual(decodeSnapshot(text, 49), [
    { key: 'a', value: 1, tags: [], storedAt: 7, expiresAt: null },
    { key: 'b', value: { x: 1 }, tags: ['t'], storedAt: 7, expiresAt: 50 },
  ]);
  assert.deepEqual(decodeSnapshot(text, 50).map((e) => e.key), ['a']);
  throwsCode(() => decodeSnapshot('nope', 0), 'ESNAPSHOT', 'invalid snapshot: not JSON');
  throwsCode(() => decodeSnapshot('[]', 0), 'ESNAPSHOT', 'invalid snapshot: expected an object');
  throwsCode(() => decodeSnapshot('{"version":2,"entries":[]}', 0), 'ESNAPSHOT', 'unsupported snapshot version: 2');
  throwsCode(() => decodeSnapshot('{"version":1}', 0), 'ESNAPSHOT', 'invalid snapshot: entries must be an array');
  throwsCode(() => decodeSnapshot('{"version":1,"entries":[{"key":"a"},{"key":""}]}', 0), 'ESNAPSHOT', 'invalid snapshot entry at index 1');
  throwsCode(() => decodeSnapshot('{"version":1,"entries":[{"key":"a","expiresAt":"soon"}]}', 0), 'ESNAPSHOT', 'invalid snapshot entry at index 0');
});

test('Cache eviction reasons and expired-at-tail handling', () => {
  const now = clock();
  const events = [];
  const cache = new Cache({ capacity: 2, now, onEvict: (k, v, reason) => events.push(`${k}=${v}:${reason}`) });
  cache.set('a', 1, { ttl: 10 }).set('b', 2);
  now.advance(10);
  cache.set('c', 3); // a is the LRU and already expired
  cache.set('d', 4); // b is evicted
  assert.deepEqual(events, ['a=1:expired', 'b=2:evicted']);
  assert.deepEqual(cache.keys(), ['d', 'c']);
  const st = cache.stats();
  assert.equal(st.evictions, 1);
  assert.equal(st.expirations, 1);
  assert.equal(st.sets, 4);
  assert.equal(st.size, 2);
  assert.equal(st.capacity, 2);
});

test('get / peek / has / delete semantics and stats', () => {
  const now = clock();
  const cache = new Cache({ capacity: 2, now });
  cache.set('a', 1).set('b', 2);
  assert.equal(cache.peek('a'), 1); // no recency change
  cache.set('c', 3);
  assert.equal(cache.has('a'), false);
  assert.equal(cache.get('missing'), undefined);
  assert.equal(cache.get('b'), 2);
  cache.set('t', 9, { ttl: 5 });
  now.advance(5);
  assert.equal(cache.delete('t'), false);
  assert.equal(cache.delete('nope'), false);
  assert.equal(cache.delete('c'), false); // c was evicted when t was set
  cache.set('z', 0);
  assert.equal(cache.delete('z'), true);
  const st = cache.stats();
  assert.deepEqual(
    { hits: st.hits, misses: st.misses, deletes: st.deletes, expirations: st.expirations, evictions: st.evictions, hitRate: st.hitRate },
    { hits: 1, misses: 1, deletes: 1, expirations: 1, evictions: 2, hitRate: 0.5 },
  );
  cache.resetStats();
  assert.equal(cache.stats().hits, 0);
  throwsCode(() => cache.get(''), 'EKEY');
});

test('invalidateTag, re-tagging and tags()', () => {
  const now = clock();
  const reasons = [];
  const cache = new Cache({ now, onEvict: (k, v, r) => reasons.push(`${k}:${r}`) });
  cache.set('a', 1, { tags: ['user:1', 'all'] });
  cache.set('b', 2, { tags: ['all'], ttl: 3 });
  cache.set('c', 3, { tags: ['user:1'] });
  cache.set('c', 33, { tags: ['other'] });
  assert.deepEqual(cache.tags(), ['all', 'other', 'user:1']);
  now.advance(3);
  assert.equal(cache.invalidateTag('all'), 1);
  assert.deepEqual(reasons.sort(), ['a:invalidated', 'b:expired']);
  assert.equal(cache.invalidateTag('user:1'), 0);
  assert.equal(cache.get('c'), 33);
  assert.deepEqual(cache.tags(), ['other']);
  const st = cache.stats();
  assert.equal(st.invalidations, 1);
  assert.equal(st.expirations, 1);
  throwsCode(() => cache.invalidateTag(''), 'ETAGS', 'tag must be a non-empty string');
});

test('serialize output and restore order, capacity and errors', () => {
  const now = clock(100);
  const cache = new Cache({ now });
  cache.set('a', 1).set('b', 2, { ttl: 10, tags: ['t'] }).set('gone', 0, { ttl: 1 });
  cache.get('a');
  now.advance(1);
  assert.equal(cache.serialize(), '{"version":1,"savedAt":101,"entries":[{"key":"b","value":2,"expiresAt":110,"tags":["t"]},{"key":"a","value":1,"expiresAt":null,"tags":[]}]}');
  const evicted = [];
  const small = Cache.restore(cache.serialize(), { capacity: 1, now, onEvict: (k, v, r) => evicted.push(`${k}:${r}`) });
  assert.deepEqual(evicted, ['b:evicted']);
  assert.deepEqual(small.keys(), ['a']);
  assert.equal(small.stats().sets, 0);
  const full = Cache.restore(cache.serialize(), { now });
  assert.deepEqual(full.keys(), ['a', 'b']);
  assert.equal(full.ttl('b'), 9);
  assert.equal(full.ttl('a'), Infinity);
  throwsCode(() => Cache.restore('{"version":3,"entries":[]}', { now }), 'ESNAPSHOT', 'unsupported snapshot version: 3');
});

test('constructor validation, clear, prune and ttl', () => {
  throwsCode(() => new Cache({ capacity: 0 }), 'ECAPACITY');
  throwsCode(() => new Cache({ defaultTtl: 0 }), 'ETTL');
  throwsCode(() => new Cache({ now: 5 }), 'ECLOCK', 'now must be a function');
  const now = clock();
  const cleared = [];
  const cache = new Cache({ now, defaultTtl: 20, onEvict: (k, v, r) => cleared.push(`${k}:${r}`) });
  cache.set('a', 1).set('b', 2, { ttl: 5 }).set('c', 3, { ttl: 6 });
  assert.equal(cache.ttl('a'), 20);
  assert.equal(cache.capacity, 100);
  now.advance(6);
  assert.deepEqual(cache.keys(), ['a']);
  assert.equal(cache.size, 3);
  assert.equal(cache.prune(), 2);
  assert.equal(cache.size, 1);
  assert.equal(cache.ttl('b'), undefined);
  cache.set('d', 4);
  cleared.length = 0;
  cache.clear();
  assert.deepEqual(cleared, ['a:cleared', 'd:cleared']);
  assert.equal(cache.size, 0);
  assert.equal(cache.stats().expirations, 2);
});

test('memoize and response cache still work on top of the split modules', async () => {
  const now = clock();
  let calls = 0;
  const m = memoizeAsync(async (x) => { calls++; return x * 2; }, { cache: new Cache({ now }), ttl: 10, tags: ['m'] });
  assert.equal(await m(2), 4);
  assert.equal(await m(2), 4);
  assert.equal(calls, 1);
  assert.equal(m.invalidateTag('m'), 1);
  assert.throws(() => memoizeAsync(42), (e) => e instanceof CacheError && e.code === 'EARG');

  const rc = createResponseCache({
    cache: new Cache({ now }),
    fetch: async () => ({ status: 200, headers: { 'cache-control': 'max-age=1', 'surrogate-key': 'p1' }, body: 'hi' }),
  });
  assert.equal((await rc.get('https://ex.com/a')).cached, false);
  assert.equal((await rc.get('https://ex.com/a')).cached, true);
  assert.equal(rc.purgeKey('p1'), 1);
  assert.equal(rc.upstreamCalls(), 1);
});
