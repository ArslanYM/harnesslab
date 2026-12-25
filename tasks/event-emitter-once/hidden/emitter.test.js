import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from '../src/emitter.js';
import { createStore } from '../src/store.js';

test('once passes args, fires once, and is chainable', () => {
  const e = new EventEmitter();
  const got = [];
  assert.equal(e.once('x', (a, b) => got.push([a, b])), e);
  e.emit('x', 1, 2);
  e.emit('x', 3, 4);
  assert.deepEqual(got, [[1, 2]]);
});
test('off removes on-listeners and is chainable / no-op when missing', () => {
  const e = new EventEmitter();
  let n = 0;
  const fn = () => n++;
  e.on('x', fn);
  assert.equal(e.off('x', fn), e);
  assert.equal(e.off('x', fn), e);
  assert.equal(e.off('nope', fn), e);
  e.emit('x');
  assert.equal(n, 0);
});
test('off removes a once-listener before it fires', () => {
  const e = new EventEmitter();
  let n = 0;
  const fn = () => n++;
  e.once('x', fn);
  e.off('x', fn);
  e.emit('x');
  assert.equal(n, 0);
  assert.equal(e.listenerCount('x'), 0);
});
test('off removes every registration of the same function', () => {
  const e = new EventEmitter();
  let n = 0;
  const fn = () => n++;
  const other = () => {};
  e.on('x', fn).once('x', fn).on('x', other).on('x', fn);
  e.off('x', fn);
  assert.equal(e.listenerCount('x'), 1);
  e.emit('x');
  assert.equal(n, 0);
});
test('listenerCount counts on and once listeners', () => {
  const e = new EventEmitter();
  assert.equal(e.listenerCount('x'), 0);
  e.on('x', () => {}).once('x', () => {});
  assert.equal(e.listenerCount('x'), 2);
  e.emit('x');
  assert.equal(e.listenerCount('x'), 1);
});
test('once listener does not cause the next listener to be skipped', () => {
  const e = new EventEmitter();
  const calls = [];
  e.once('x', () => calls.push('a'));
  e.on('x', () => calls.push('b'));
  e.on('x', () => calls.push('c'));
  e.emit('x');
  assert.deepEqual(calls, ['a', 'b', 'c']);
});
test('self-removing listener does not skip neighbours', () => {
  const e = new EventEmitter();
  const calls = [];
  const a = () => { calls.push('a'); e.off('x', a); };
  e.on('x', a);
  e.on('x', () => calls.push('b'));
  e.emit('x');
  e.emit('x');
  assert.deepEqual(calls, ['a', 'b', 'b']);
});
test('listeners added during emit run only on the next emit', () => {
  const e = new EventEmitter();
  const calls = [];
  e.once('x', () => { calls.push('a'); e.on('x', () => calls.push('late')); });
  assert.equal(e.emit('x'), true);
  assert.deepEqual(calls, ['a']);
  e.emit('x');
  assert.deepEqual(calls, ['a', 'late']);
});
test('emit returns false once all once-listeners are gone', () => {
  const e = new EventEmitter();
  e.once('x', () => {});
  assert.equal(e.emit('x'), true);
  assert.equal(e.emit('x'), false);
});
test('store unsubscribe stops notifications', () => {
  const store = createStore({ n: 0 });
  const seen = [];
  const unsub = store.subscribe(s => seen.push(s.n));
  store.setState({ n: 1 });
  unsub();
  store.setState({ n: 2 });
  assert.deepEqual(seen, [1]);
});
