import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../src/storage.js';

test('set then get round-trips a value (promise API)', async () => {
  const store = createStore();
  await store.set('a', { n: 1 });
  assert.deepEqual(await store.get('a'), { n: 1 });
});

test('get on a missing key rejects', async () => {
  const store = createStore();
  await assert.rejects(store.get('nope'), { message: 'Key not found: nope' });
});
