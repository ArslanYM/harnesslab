import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore } from '../src/store.js';
import { createManualClock } from '../src/clock.js';

test('LRU eviction and TTL', () => {
  const clock = createManualClock(0);
  const store = new MemoryStore({ maxEntries: 2, clock });
  store.set('a', 1, { ttl: 100 }).set('b', 2);
  store.get('a');
  store.set('c', 3);
  assert.deepEqual(store.keys(), ['a', 'c']);
  clock.advance(100);
  assert.equal(store.get('a'), undefined);
});

test('invalidateTag removes tagged entries', () => {
  const store = new MemoryStore({ clock: createManualClock(0) });
  store.set('u1', 'ada', { tags: ['users', 'team:7'] });
  store.set('u2', 'bob', { tags: ['users'] });
  store.set('cfg', {}, {});
  assert.equal(store.invalidateTag('users'), 2);
  assert.deepEqual(store.keys(), ['cfg']);
  assert.equal(store.stats().invalidations, 2);
});

test('tagsOf returns the sorted tags', () => {
  const store = new MemoryStore({ clock: createManualClock(0) });
  store.set('u1', 'ada', { tags: ['users', 'team:7', 'users'] });
  assert.deepEqual(store.tagsOf('u1'), ['team:7', 'users']);
  assert.equal(store.tagsOf('missing'), undefined);
});
