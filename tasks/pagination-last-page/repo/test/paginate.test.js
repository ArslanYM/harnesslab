import test from 'node:test';
import assert from 'node:assert/strict';
import { paginate } from '../src/paginate.js';

const range = n => Array.from({ length: n }, (_, i) => i + 1);

test('first page has perPage items', () => {
  const r = paginate(range(45), 1, 10);
  assert.deepEqual(r.items, range(10));
  assert.equal(r.hasPrev, false);
  assert.equal(r.hasNext, true);
});

test('last page holds the remaining items', () => {
  assert.deepEqual(paginate(range(45), 5, 10).items, [41, 42, 43, 44, 45]);
});
