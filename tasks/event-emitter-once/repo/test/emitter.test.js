import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from '../src/emitter.js';

test('on + emit passes arguments', () => {
  const e = new EventEmitter();
  const got = [];
  e.on('x', (a, b) => got.push([a, b]));
  assert.equal(e.emit('x', 1, 2), true);
  assert.deepEqual(got, [[1, 2]]);
  assert.equal(e.emit('nothing'), false);
});
test('once fires a single time', () => {
  const e = new EventEmitter();
  let n = 0;
  e.once('x', () => n++);
  e.emit('x');
  e.emit('x');
  assert.equal(n, 1);
});
