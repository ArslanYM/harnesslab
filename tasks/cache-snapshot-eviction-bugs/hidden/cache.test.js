import test from 'node:test';
import assert from 'node:assert/strict';
import { ResponseCache } from '../src/cache.js';
import { snapshot, restore, inspectSnapshot } from '../src/snapshot.js';
import { createGateway } from '../src/gateway.js';

function clock(start = 0) {
  let t = start;
  const now = () => t;
  now.advance = (ms) => { t += ms; };
  return now;
}

test('get makes an entry most recently used', () => {
  const cache = new ResponseCache({ maxEntries: 3, now: clock() });
  cache.set('a', 1).set('b', 2).set('c', 3);
  assert.equal(cache.get('a'), 1);
  cache.set('d', 4);
  assert.deepEqual(cache.keys(), ['d', 'a', 'c']);
  assert.equal(cache.has('b'), false);
  cache.get('c');
  cache.set('e', 5);
  assert.deepEqual(cache.keys(), ['e', 'c', 'd']);
  assert.equal(cache.getStats().evictions, 2);
  assert.equal(cache.size, 3);
});

test('deleting the least recently used entry keeps the order intact', () => {
  const cache = new ResponseCache({ maxEntries: 3, now: clock() });
  cache.set('a', 1).set('b', 2).set('c', 3);
  assert.equal(cache.delete('a'), true);
  cache.set('d', 4).set('e', 5);
  assert.deepEqual(cache.keys(), ['e', 'd', 'c']);
  assert.equal(cache.size, 3);
  assert.equal(cache.getStats().evictions, 1);
  assert.equal(cache.has('b'), false);
});

test('re-setting the least recently used key moves it to the front', () => {
  const cache = new ResponseCache({ maxEntries: 2, now: clock() });
  cache.set('a', 1).set('b', 2);
  cache.set('a', 10);
  cache.set('c', 3);
  assert.deepEqual(cache.keys(), ['c', 'a']);
  assert.equal(cache.get('a'), 10);
});

test('purgeExpired at the tail does not break later evictions', () => {
  const now = clock();
  const cache = new ResponseCache({ maxEntries: 3, now, defaultTtl: null });
  cache.set('old', 0, { ttl: 10 }).set('b', 2).set('c', 3);
  now.advance(10);
  assert.equal(cache.purgeExpired(), 1);
  cache.set('d', 4).set('e', 5);
  assert.deepEqual(cache.keys(), ['e', 'd', 'c']);
  assert.equal(cache.size, 3);
  const st = cache.getStats();
  assert.equal(st.expirations, 1);
  assert.equal(st.evictions, 1);
});

test('random operation sequences match a reference LRU model', () => {
  let seed = 12345;
  const rand = (n) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % n;
  };
  for (let round = 0; round < 20; round++) {
    const max = 2 + (round % 4);
    const cache = new ResponseCache({ maxEntries: max, now: clock(), defaultTtl: null });
    let order = []; // MRU first
    const tagsOf = new Map();
    let evictions = 0;
    let invalidations = 0;
    for (let step = 0; step < 200; step++) {
      const key = `k${rand(8)}`;
      const op = rand(10);
      if (op < 4) {
        const tags = rand(3) === 0 ? [] : [`t${rand(3)}`];
        cache.set(key, step, { tags });
        order = [key, ...order.filter((k) => k !== key)];
        tagsOf.set(key, tags);
        while (order.length > max) {
          tagsOf.delete(order.pop());
          evictions++;
        }
      } else if (op < 7) {
        const hit = order.includes(key);
        assert.equal(cache.get(key) !== undefined, hit, `round ${round} step ${step} get ${key}`);
        if (hit) order = [key, ...order.filter((k) => k !== key)];
      } else if (op < 9) {
        const present = order.includes(key);
        assert.equal(cache.delete(key), present);
        order = order.filter((k) => k !== key);
        tagsOf.delete(key);
      } else {
        const tag = `t${rand(3)}`;
        const victims = order.filter((k) => tagsOf.get(k).includes(tag));
        assert.equal(cache.invalidate(tag), victims.length, `round ${round} step ${step} invalidate ${tag}`);
        invalidations += victims.length;
        order = order.filter((k) => !victims.includes(k));
        for (const v of victims) tagsOf.delete(v);
      }
      assert.deepEqual(cache.keys(), order, `round ${round} step ${step}`);
      assert.equal(cache.size, order.length);
    }
    assert.equal(cache.getStats().evictions, evictions);
    assert.equal(cache.getStats().invalidations, invalidations);
  }
});

test('re-setting a key replaces its tags', () => {
  const cache = new ResponseCache({ now: clock() });
  cache.set('k', 1, { tags: ['a'] });
  cache.set('k', 2, { tags: ['b'] });
  assert.deepEqual(cache.tagsOf('k'), ['b']);
  assert.equal(cache.invalidate('a'), 0);
  assert.equal(cache.get('k'), 2);
  assert.equal(cache.invalidate('b'), 1);
  assert.equal(cache.has('k'), false);
  assert.equal(cache.getStats().invalidations, 1);
});

test('re-setting a key without tags removes its old tags', () => {
  const cache = new ResponseCache({ now: clock() });
  cache.set('k', 1, { tags: ['a', 'b'] });
  cache.set('k', 2);
  assert.deepEqual(cache.tagsOf('k'), []);
  assert.equal(cache.invalidate('a'), 0);
  assert.equal(cache.invalidate('b'), 0);
  assert.equal(cache.peek('k'), 2);
  assert.equal(cache.getStats().invalidations, 0);
});

test('invalidate counts only live entries; expired tagged entries are expirations', () => {
  const now = clock();
  const cache = new ResponseCache({ now, defaultTtl: null });
  cache.set('a', 1, { tags: ['t'] });
  cache.set('b', 2, { tags: ['t'], ttl: 5 });
  cache.set('c', 3, { tags: ['t', 'u'] });
  now.advance(5);
  assert.equal(cache.invalidate('t'), 2);
  assert.equal(cache.size, 0);
  const st = cache.getStats();
  assert.equal(st.invalidations, 2);
  assert.equal(st.expirations, 1);
  assert.equal(cache.invalidate('u'), 0);
});

test('restoring over an existing key replaces its tags', () => {
  const now = clock();
  const source = new ResponseCache({ now });
  source.set('k', 'new', { tags: ['fresh'] });
  const target = new ResponseCache({ now });
  target.set('k', 'old', { tags: ['stale'] });
  assert.equal(restore(target, snapshot(source)), 1);
  assert.equal(target.peek('k'), 'new');
  assert.deepEqual(target.tagsOf('k'), ['fresh']);
  assert.equal(target.invalidate('stale'), 0);
  assert.equal(target.invalidate('fresh'), 1);
});

test('restore keeps absolute expiry times', () => {
  const now = clock(10_000);
  const cache = new ResponseCache({ now });
  cache.set('short', 1, { ttl: 1000 }); // expires at 11000
  cache.set('long', 2, { ttl: 5000 }); // expires at 15000
  cache.set('forever', 3, { ttl: null });
  const text = snapshot(cache);
  now.advance(4000); // 14000
  const next = new ResponseCache({ now });
  assert.equal(restore(next, text), 2);
  assert.deepEqual(next.keys(), ['forever', 'long']);
  now.advance(999); // 14999
  assert.equal(next.get('long'), 2);
  now.advance(1); // 15000
  assert.equal(next.get('long'), undefined);
  now.advance(1e9);
  assert.equal(next.get('forever'), 3);
});

test('entries expiring exactly at restore time are skipped', () => {
  const now = clock(0);
  const cache = new ResponseCache({ now });
  cache.set('a', 1, { ttl: 100 });
  cache.set('b', 2, { ttl: 101 });
  const text = snapshot(cache);
  now.advance(100);
  const next = new ResponseCache({ now });
  assert.equal(restore(next, text), 1);
  assert.deepEqual(next.keys(), ['b']);
  now.advance(1);
  assert.equal(next.has('b'), false);
});

test('restore preserves recency and evicts the least recently used on overflow', () => {
  const now = clock();
  const cache = new ResponseCache({ now, defaultTtl: null });
  cache.set('a', 1).set('b', 2).set('c', 3);
  cache.get('a');
  const text = snapshot(cache);
  assert.equal(inspectSnapshot(text).entries, 3);
  const small = new ResponseCache({ maxEntries: 2, now });
  restore(small, text);
  assert.deepEqual(small.keys(), ['a', 'c']);
  small.get('c');
  small.set('d', 4);
  assert.deepEqual(small.keys(), ['d', 'c']);
  assert.equal(small.getStats().sets, 1);
});

test('gateway: cache hits, LRU and purge by tag', async () => {
  const now = clock();
  let calls = 0;
  const tagsFor = { '/p/1': 'product:1 all', '/p/2': 'product:2 all', '/p/3': 'product:3' };
  const gateway = createGateway({
    cache: new ResponseCache({ maxEntries: 2, now }),
    upstream: async (req) => {
      calls++;
      return { status: 200, headers: { 'cache-control': 'max-age=60', 'x-cache-tags': tagsFor[req.url] }, body: req.url };
    },
  });
  assert.equal((await gateway.handle({ url: '/p/1' })).headers['x-cache'], 'MISS');
  await gateway.handle({ url: '/p/2' });
  assert.equal((await gateway.handle({ url: '/p/1' })).headers['x-cache'], 'HIT');
  await gateway.handle({ url: '/p/3' }); // evicts /p/2
  assert.equal((await gateway.handle({ url: '/p/1' })).headers['x-cache'], 'HIT');
  assert.equal(gateway.purge('all'), 1);
  assert.equal(gateway.purge('product:3'), 1);
  assert.equal(calls, 3);
});
