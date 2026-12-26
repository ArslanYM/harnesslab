import test from 'node:test';
import assert from 'node:assert/strict';
import { Cache } from '../src/cache.js';

function clock(start = 0) {
  let t = start;
  const now = () => t;
  now.advance = (ms) => { t += ms; };
  return now;
}

test('evicts the least recently used entry', () => {
  const cache = new Cache({ capacity: 2, now: clock() });
  cache.set('a', 1).set('b', 2);
  cache.get('a');
  cache.set('c', 3);
  assert.deepEqual(cache.keys(), ['c', 'a']);
});

test('entries expire after their ttl', () => {
  const now = clock(1000);
  const cache = new Cache({ now });
  cache.set('x', 'v', { ttl: 50 });
  now.advance(49);
  assert.equal(cache.get('x'), 'v');
  now.advance(1);
  assert.equal(cache.get('x'), undefined);
});

test('serialize / restore round trip', () => {
  const now = clock(0);
  const cache = new Cache({ now });
  cache.set('a', { n: 1 }, { tags: ['t'] });
  const copy = Cache.restore(cache.serialize(), { now });
  assert.deepEqual(copy.get('a'), { n: 1 });
  assert.equal(copy.invalidateTag('t'), 1);
});
