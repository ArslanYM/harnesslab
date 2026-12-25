import test from 'node:test';
import assert from 'node:assert/strict';
import { LRUCache } from '../src/lru.js';

test('evicts least recently used', () => {
  const c = new LRUCache(2);
  c.set('a', 1).set('b', 2);
  c.get('a');
  c.set('c', 3);
  assert.equal(c.has('b'), false);
  assert.equal(c.get('a'), 1);
});
test('entry with ttl expires', () => {
  let t = 1000;
  const c = new LRUCache(10, { now: () => t });
  c.set('a', 1, { ttl: 100 });
  t = 1050;
  assert.equal(c.get('a'), 1);
  t = 1100;
  assert.equal(c.get('a'), undefined);
});
