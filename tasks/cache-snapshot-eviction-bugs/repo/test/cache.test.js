import test from 'node:test';
import assert from 'node:assert/strict';
import { ResponseCache } from '../src/cache.js';
import { snapshot, restore } from '../src/snapshot.js';

function clock(start = 0) {
  let t = start;
  const now = () => t;
  now.advance = (ms) => { t += ms; };
  return now;
}

test('reading an entry protects it from eviction', () => {
  const cache = new ResponseCache({ maxEntries: 3, now: clock() });
  cache.set('a', 1).set('b', 2).set('c', 3);
  cache.get('a');
  cache.set('d', 4);
  assert.deepEqual(cache.keys(), ['d', 'a', 'c']);
});

test('invalidate removes tagged entries', () => {
  const cache = new ResponseCache({ now: clock() });
  cache.set('p1', 'x', { tags: ['product:1'] });
  cache.set('p2', 'y', { tags: ['product:2'] });
  assert.equal(cache.invalidate('product:1'), 1);
  assert.deepEqual(cache.keys(), ['p2']);
});

test('restored entries keep their absolute expiry time', () => {
  const now = clock(1000);
  const cache = new ResponseCache({ now });
  cache.set('a', 'v', { ttl: 500 }); // expires at 1500
  const text = snapshot(cache);
  now.advance(300);
  const next = new ResponseCache({ now });
  assert.equal(restore(next, text), 1);
  now.advance(199);
  assert.equal(next.get('a'), 'v');
  now.advance(1);
  assert.equal(next.get('a'), undefined);
});
