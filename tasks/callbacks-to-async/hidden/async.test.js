import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../src/storage.js';
import { saveSession, loadSession } from '../src/session.js';
import { addItem, cartTotal } from '../src/cart.js';

test('store methods return promises and resolve with results', async () => {
  const store = createStore();
  const p = store.set('user:1', { name: 'Ada' });
  assert.ok(p instanceof Promise);
  assert.equal(await p, undefined);
  assert.deepEqual(await store.get('user:1'), { name: 'Ada' });
  await store.set('user:2', { name: 'Bo' });
  await store.set('order:9', {});
  assert.deepEqual(await store.list('user:'), ['user:1', 'user:2']);
  assert.equal(await store.remove('user:1'), true);
  assert.deepEqual(await store.list('user:'), ['user:2']);
});

test('get/remove of a missing key reject with the same message', async () => {
  const store = createStore();
  await assert.rejects(store.get('missing'), { message: 'Key not found: missing' });
  await assert.rejects(store.remove('gone'), { message: 'Key not found: gone' });
});

test('invalid keys reject (not throw synchronously) with a TypeError', async () => {
  const store = createStore();
  let p;
  assert.doesNotThrow(() => { p = store.set('', 1); });
  await assert.rejects(p, { name: 'TypeError', message: 'Key must be a non-empty string' });
  let q;
  assert.doesNotThrow(() => { q = store.get(42); });
  await assert.rejects(q, { name: 'TypeError', message: 'Key must be a non-empty string' });
});

test('stored values are copies', async () => {
  const store = createStore();
  const v = { tags: ['a'] };
  await store.set('k', v);
  v.tags.push('b');
  const got = await store.get('k');
  assert.deepEqual(got, { tags: ['a'] });
  got.tags.push('c');
  assert.deepEqual(await store.get('k'), { tags: ['a'] });
});

test('saveSession / loadSession are async', async () => {
  const store = createStore();
  const p = saveSession(store, 's1', { user: 'ada' });
  assert.ok(p instanceof Promise);
  assert.equal(await p, 's1');
  assert.deepEqual(await loadSession(store, 's1'), { user: 'ada', id: 's1' });
  await assert.rejects(loadSession(store, 'nope'), { message: 'Session not found: nope' });
});

test('addItem creates, merges and persists the cart', async () => {
  const store = createStore();
  const p = addItem(store, 'u1', { sku: 'A', qty: 2, priceCents: 150 });
  assert.ok(p instanceof Promise);
  assert.deepEqual(await p, { items: [{ sku: 'A', qty: 2, priceCents: 150 }] });
  await addItem(store, 'u1', { sku: 'B', qty: 1, priceCents: 1000 });
  const cart = await addItem(store, 'u1', { sku: 'A', qty: 1, priceCents: 150 });
  assert.deepEqual(cart, { items: [{ sku: 'A', qty: 3, priceCents: 150 }, { sku: 'B', qty: 1, priceCents: 1000 }] });
  assert.deepEqual(await store.get('cart:u1'), cart);
});

test('addItem rejects invalid items', async () => {
  const store = createStore();
  await assert.rejects(addItem(store, 'u1', { sku: 'A', qty: 0, priceCents: 1 }), { message: 'Invalid item' });
  await assert.rejects(addItem(store, 'u1', null), { message: 'Invalid item' });
});

test('cartTotal resolves to the total, or 0 for no cart', async () => {
  const store = createStore();
  const empty = cartTotal(store, 'nobody');
  assert.ok(empty instanceof Promise);
  assert.equal(await empty, 0);
  await addItem(store, 'u2', { sku: 'A', qty: 3, priceCents: 150 });
  await addItem(store, 'u2', { sku: 'B', qty: 1, priceCents: 1000 });
  assert.equal(await cartTotal(store, 'u2'), 1450);
});
