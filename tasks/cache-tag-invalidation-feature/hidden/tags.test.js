import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore } from '../src/store.js';
import { createManualClock } from '../src/clock.js';
import { StoreError, PersistError } from '../src/errors.js';
import { COUNTERS } from '../src/stats.js';
import { dump, load, summarizeDump, DUMP_VERSION } from '../src/persist.js';
import { createLoader } from '../src/loader.js';
import { formatStats, describe } from '../src/inspect.js';

function setup(opts = {}) {
  const clock = createManualClock(1000);
  const events = [];
  const store = new MemoryStore({ clock, onEvict: (k, v, r) => events.push(`${k}:${r}`), ...opts });
  return { clock, events, store };
}

function storeError(code, message) {
  return (err) => {
    assert.ok(err instanceof StoreError);
    assert.equal(err.code, code);
    assert.equal(err.message, message);
    return true;
  };
}

test('set validates tags before changing anything and ignores duplicates', () => {
  const { store } = setup();
  store.set('k', 'old', { tags: ['a'] });
  for (const bad of ['a', [''], ['ok', 3], {}]) {
    assert.throws(() => store.set('k', 'new', { tags: bad }), storeError('EARG', 'tags must be an array of non-empty strings'));
  }
  assert.equal(store.peek('k'), 'old');
  assert.deepEqual(store.tagsOf('k'), ['a']);
  assert.equal(store.stats().writes, 1);
  store.set('d', 1, { tags: ['z', 'b', 'z', 'b'] });
  assert.deepEqual(store.tagsOf('d'), ['b', 'z']);
  const copy = store.tagsOf('d');
  copy.push('mutated');
  assert.deepEqual(store.tagsOf('d'), ['b', 'z']);
});

test('re-setting a key replaces its tags', () => {
  const { store } = setup();
  store.set('k', 1, { tags: ['a', 'b'] });
  store.set('k', 2, { tags: ['b', 'c'] });
  assert.deepEqual(store.tagsOf('k'), ['b', 'c']);
  assert.equal(store.invalidateTag('a'), 0);
  assert.equal(store.get('k'), 2);
  store.set('k', 3);
  assert.deepEqual(store.tagsOf('k'), []);
  assert.equal(store.invalidateTag('b'), 0);
  assert.equal(store.invalidateTag('c'), 0);
  assert.equal(store.get('k'), 3);
  assert.deepEqual(store.tags(), []);
});

test('invalidateTag: live vs expired entries, reasons, counters, errors', () => {
  const { store, clock, events } = setup();
  store.set('a', 1, { tags: ['t'] });
  store.set('b', 2, { tags: ['t'], ttl: 10 });
  store.set('c', 3, { tags: ['t', 'u'], ttl: 50 });
  store.set('d', 4, { tags: ['u'] });
  clock.advance(10);
  assert.equal(store.invalidateTag('t'), 2);
  assert.deepEqual(events.sort(), ['a:invalidated', 'b:expired', 'c:invalidated']);
  assert.deepEqual(store.keys(), ['d']);
  const st = store.stats();
  assert.equal(st.invalidations, 2);
  assert.equal(st.expired, 1);
  assert.equal(st.deletes, 0);
  assert.equal(store.invalidateTag('t'), 0);
  assert.equal(store.invalidateTag('never-used'), 0);
  assert.deepEqual(store.tags(), ['u']);
  for (const bad of ['', 5, undefined]) {
    assert.throws(() => store.invalidateTag(bad), storeError('EARG', 'tag must be a non-empty string'));
  }
});

test('tagsOf on an expired entry removes it as an expiration', () => {
  const { store, clock, events } = setup();
  store.set('k', 1, { ttl: 5, tags: ['x'] });
  assert.deepEqual(store.tagsOf('k'), ['x']);
  clock.advance(5);
  assert.equal(store.tagsOf('k'), undefined);
  assert.deepEqual(events, ['k:expired']);
  assert.equal(store.size, 0);
  assert.equal(store.stats().expired, 1);
});

test('capacity eviction drops tag associations', () => {
  const { store, events } = setup({ maxEntries: 2 });
  store.set('a', 1, { tags: ['grp'] });
  store.set('b', 2, { tags: ['other'] });
  store.set('c', 3); // evicts a
  assert.deepEqual(events, ['a:evicted']);
  assert.deepEqual(store.tags(), ['other']);
  store.set('a', 'again'); // same key, no tags this time (evicts b)
  assert.equal(store.invalidateTag('grp'), 0);
  assert.equal(store.get('a'), 'again');
  assert.equal(store.stats().invalidations, 0);
});

test('delete and clear drop tag associations', () => {
  const { store } = setup();
  store.set('a', 1, { tags: ['x'] });
  store.set('b', 2, { tags: ['y'] });
  assert.equal(store.delete('a'), true);
  assert.deepEqual(store.tags(), ['y']);
  store.set('a', 'plain');
  assert.equal(store.invalidateTag('x'), 0);
  assert.equal(store.clear(), 2);
  assert.deepEqual(store.tags(), []);
  store.set('b', 'plain');
  assert.equal(store.invalidateTag('y'), 0);
  assert.equal(store.get('b'), 'plain');
});

test('tags() purges expired entries first', () => {
  const { store, clock, events } = setup();
  store.set('a', 1, { tags: ['m', 'shared'], ttl: 20 });
  store.set('b', 2, { tags: ['shared', 'b-only'] });
  store.set('c', 3, { tags: ['gone'], ttl: 20 });
  assert.deepEqual(store.tags(), ['b-only', 'gone', 'm', 'shared']);
  clock.advance(20);
  assert.deepEqual(store.tags(), ['b-only', 'shared']);
  assert.deepEqual(events, ['a:expired', 'c:expired']);
  assert.equal(store.size, 1);
});

test('entries() exposes tags and restoreEntry accepts them', () => {
  const { store } = setup();
  store.set('a', 1, { tags: ['q', 'p'] });
  store.set('b', 2);
  store.restoreEntry('c', 3, null, ['r']);
  store.restoreEntry('d', 4, null);
  assert.deepEqual(store.entries().map((e) => [e.key, e.tags]), [['a', ['p', 'q']], ['b', []], ['c', ['r']], ['d', []]]);
  assert.equal(store.invalidateTag('r'), 1);
  assert.equal(store.stats().writes, 2);
});

test('invalidations counter is in COUNTERS, stats() and resetStats()', () => {
  assert.deepEqual([...COUNTERS], ['hits', 'misses', 'writes', 'deletes', 'evictions', 'expired', 'invalidations']);
  const { store } = setup();
  store.set('a', 1, { tags: ['t'] });
  store.invalidateTag('t');
  assert.equal(store.stats().invalidations, 1);
  store.resetStats();
  assert.deepEqual(store.stats(), {
    hits: 0, misses: 0, writes: 0, deletes: 0, evictions: 0, expired: 0, invalidations: 0, hitRatio: 0, size: 0, maxEntries: 1000,
  });
});

test('dump writes version 2 with tags', () => {
  const { store } = setup();
  store.set('a', 1, { tags: ['y', 'x'] });
  store.set('b', 'two', { ttl: 30 });
  assert.equal(DUMP_VERSION, 2);
  assert.equal(
    dump(store),
    '{"version":2,"createdAt":1000,"entries":[{"key":"a","value":1,"expiresAt":null,"tags":["x","y"]},{"key":"b","value":"two","expiresAt":1030,"tags":[]}]}',
  );
});

test('load restores tags from version 2 dumps', () => {
  const { store, clock } = setup();
  store.set('a', 1, { tags: ['t'] });
  store.set('b', 2, { tags: ['t', 'u'], ttl: 100 });
  store.set('c', 3);
  const text = dump(store);
  const target = new MemoryStore({ clock });
  assert.equal(load(target, text), 3);
  assert.deepEqual(target.keys(), ['a', 'b', 'c']);
  assert.deepEqual(target.tagsOf('b'), ['t', 'u']);
  assert.deepEqual(target.tags(), ['t', 'u']);
  assert.equal(target.invalidateTag('t'), 2);
  assert.deepEqual(target.keys(), ['c']);
});

test('load accepts version 1, rejects other versions and bad tags', () => {
  const clock = createManualClock(0);
  const v1 = '{"version":1,"createdAt":0,"entries":[{"key":"a","value":1,"expiresAt":null},{"key":"b","value":2,"expiresAt":50}]}';
  const store = new MemoryStore({ clock });
  assert.equal(load(store, v1), 2);
  assert.deepEqual(store.tagsOf('a'), []);
  assert.deepEqual(store.tags(), []);
  assert.deepEqual(summarizeDump(v1, 0), { version: 1, createdAt: 0, total: 2, live: 2, expiring: 1 });

  const isPersist = (message) => (err) => err instanceof PersistError && err.message === message;
  assert.throws(() => load(store, '{"version":3,"createdAt":0,"entries":[]}'), isPersist('unsupported dump version: 3'));
  const badTags = '{"version":2,"createdAt":0,"entries":[{"key":"x","value":1,"expiresAt":null,"tags":["ok"]},{"key":"y","value":1,"expiresAt":null,"tags":[""]}]}';
  assert.throws(() => load(store, badTags), isPersist('invalid entry at index 1'));
  const missingTags = '{"version":2,"createdAt":0,"entries":[{"key":"x","value":1,"expiresAt":null}]}';
  assert.throws(() => load(store, missingTags), isPersist('invalid entry at index 0'));
  assert.equal(store.has('x'), false);
  const v2 = '{"version":2,"createdAt":0,"entries":[{"key":"x","value":1,"expiresAt":10,"tags":["t"]}]}';
  assert.deepEqual(summarizeDump(v2, 10), { version: 2, createdAt: 0, total: 1, live: 0, expiring: 0 });
});

test('loader applies tags (array or function) on fetch and prime, and exposes invalidateTag', async () => {
  const clock = createManualClock(0);
  const store = new MemoryStore({ clock });
  const fixed = createLoader(store, async (key) => `v:${key}`, { tags: ['loaded'], ttl: 100 });
  assert.equal(await fixed.get('a'), 'v:a');
  assert.deepEqual(store.tagsOf('a'), ['loaded']);
  assert.equal(store.ttlOf('a'), 100);
  fixed.prime('p', 1);
  assert.deepEqual(store.tagsOf('p'), ['loaded']);
  assert.equal(fixed.invalidateTag('loaded'), 2);
  assert.equal(store.size, 0);

  const seen = [];
  const dynamic = createLoader(store, async (key) => ({ team: key.length }), {
    tags: (key, value) => { seen.push([key, value]); return [`team:${value.team}`]; },
  });
  await dynamic.get('abc');
  assert.deepEqual(seen, [['abc', { team: 3 }]]);
  assert.deepEqual(store.tagsOf('abc'), ['team:3']);
  assert.equal(store.ttlOf('abc'), null);

  const plain = createLoader(store, async () => 1);
  await plain.get('n');
  assert.deepEqual(store.tagsOf('n'), []);
  assert.throws(() => createLoader(store, async () => 1, { tags: 'x' }), storeError('EARG', 'tags must be an array or a function'));
});

test('inspector shows invalidations and tags', () => {
  const { store, clock } = setup();
  store.set('user:1', { name: 'Ada' }, { tags: ['users', 'team:7'] });
  store.set('cfg', 1, { ttl: 500 });
  store.set('x', 0, { tags: ['gone'] });
  store.invalidateTag('gone');
  clock.advance(100);
  assert.equal(
    formatStats(store.stats()),
    'entries: 2/1000\nhits: 0\nmisses: 0\nhit ratio: 0.0%\nwrites: 3\ndeletes: 0\nevictions: 0\ninvalidations: 1\nexpired: 0',
  );
  assert.equal(describe(store), 'cfg = 1 (expires in 400ms)\nuser:1 = {"name":"Ada"} (no expiry) [tags: team:7, users]');
});
