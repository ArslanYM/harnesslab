import test from 'node:test';
import assert from 'node:assert/strict';
import { LRUCache } from '../src/lru.js';
import { createSessionStore } from '../src/sessions.js';

function clock(start = 1000) {
  const c = { t: start, now: () => c.t };
  return c;
}

test('ttl boundary: alive at t+n-1, expired at t+n', () => {
  const k = clock();
  const c = new LRUCache(5, { now: k.now });
  c.set('a', 1, { ttl: 100 });
  k.t = 1099;
  assert.equal(c.has('a'), true);
  assert.equal(c.get('a'), 1);
  k.t = 1100;
  assert.equal(c.get('a'), undefined);
});
test('expired entries stop counting toward size after get/has', () => {
  const k = clock();
  const c = new LRUCache(5, { now: k.now });
  c.set('a', 1, { ttl: 10 }).set('b', 2, { ttl: 10 }).set('keep', 3);
  k.t = 2000;
  assert.equal(c.has('a'), false);
  assert.equal(c.size, 2);
  assert.equal(c.get('b'), undefined);
  assert.equal(c.size, 1);
  assert.equal(c.get('keep'), 3);
});
test('entries without ttl or defaultTtl never expire', () => {
  const k = clock();
  const c = new LRUCache(5, { now: k.now });
  c.set('a', 1);
  k.t = 1e12;
  assert.equal(c.get('a'), 1);
});
test('defaultTtl applies, explicit ttl overrides it', () => {
  const k = clock();
  const c = new LRUCache(5, { now: k.now, defaultTtl: 50 });
  c.set('d', 1);
  c.set('long', 2, { ttl: 500 });
  k.t = 1050;
  assert.equal(c.get('d'), undefined);
  assert.equal(c.get('long'), 2);
});
test('set refreshes ttl, including on an expired key', () => {
  const k = clock();
  const c = new LRUCache(5, { now: k.now });
  c.set('a', 1, { ttl: 100 });
  k.t = 1080;
  c.set('a', 2, { ttl: 100 });
  k.t = 1150;
  assert.equal(c.get('a'), 2);
  k.t = 1180;
  assert.equal(c.get('a'), undefined);
  c.set('a', 3, { ttl: 100 });
  k.t = 1279;
  assert.equal(c.get('a'), 3);
});
test('re-set without ttl makes entry non-expiring', () => {
  const k = clock();
  const c = new LRUCache(5, { now: k.now });
  c.set('a', 1, { ttl: 10 });
  c.set('a', 2);
  k.t = 1e9;
  assert.equal(c.get('a'), 2);
});
test('get does not extend ttl', () => {
  const k = clock();
  const c = new LRUCache(5, { now: k.now });
  c.set('a', 1, { ttl: 100 });
  k.t = 1090;
  assert.equal(c.get('a'), 1);
  k.t = 1100;
  assert.equal(c.get('a'), undefined);
});
test('LRU eviction still works with ttl entries', () => {
  const k = clock();
  const c = new LRUCache(2, { now: k.now });
  c.set('a', 1, { ttl: 1000 }).set('b', 2, { ttl: 1000 });
  c.get('a');
  c.set('c', 3);
  assert.equal(c.has('b'), false);
  assert.equal(c.get('a'), 1);
  assert.equal(c.get('c'), 3);
  assert.equal(c.size, 2);
});
test('session store expires sessions and save restarts expiry', () => {
  const k = clock();
  const s = createSessionStore({ capacity: 10, ttlMs: 100, now: k.now });
  s.save('u1', { name: 'ann' });
  k.t = 1099;
  assert.deepEqual(s.load('u1'), { name: 'ann' });
  s.save('u1', { name: 'ann2' });
  k.t = 1150;
  assert.deepEqual(s.load('u1'), { name: 'ann2' });
  k.t = 1199;
  assert.equal(s.load('u1'), undefined);
});
test('session store without ttlMs never expires', () => {
  const k = clock();
  const s = createSessionStore({ capacity: 10, now: k.now });
  s.save('u1', 1);
  k.t = 1e12;
  assert.equal(s.load('u1'), 1);
});
