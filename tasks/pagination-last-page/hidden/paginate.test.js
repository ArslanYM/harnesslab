import test from 'node:test';
import assert from 'node:assert/strict';
import { paginate } from '../src/paginate.js';
import { pageSummary } from '../src/summary.js';

const range = n => Array.from({ length: n }, (_, i) => i + 1);

test('last page contains every remaining item', () => {
  assert.deepEqual(paginate(range(45), 5, 10).items, [41, 42, 43, 44, 45]);
  assert.deepEqual(paginate(range(7), 3, 3).items, [7]);
});

test('middle pages have exactly perPage items', () => {
  assert.deepEqual(paginate(range(45), 2, 10).items, range(20).slice(10));
});

test('totalPages for exact multiples, remainders and empty lists', () => {
  assert.equal(paginate(range(40), 1, 10).totalPages, 4);
  assert.equal(paginate(range(45), 1, 10).totalPages, 5);
  assert.equal(paginate(range(1), 1, 10).totalPages, 1);
  assert.equal(paginate([], 1, 10).totalPages, 0);
});

test('hasNext is false on the last page of an exact multiple', () => {
  const r = paginate(range(40), 4, 10);
  assert.deepEqual(r.items, [31, 32, 33, 34, 35, 36, 37, 38, 39, 40]);
  assert.equal(r.hasNext, false);
  assert.equal(r.hasPrev, true);
});

test('out-of-range page returns empty items with full metadata', () => {
  assert.deepEqual(paginate(range(45), 7, 10), {
    items: [], page: 7, perPage: 10, totalItems: 45, totalPages: 5, hasPrev: true, hasNext: false,
  });
  assert.deepEqual(paginate([], 1, 10), {
    items: [], page: 1, perPage: 10, totalItems: 0, totalPages: 0, hasPrev: false, hasNext: false,
  });
});

test('does not modify the input array', () => {
  const input = range(12);
  paginate(input, 2, 5);
  assert.deepEqual(input, range(12));
});

test('invalid page or perPage throws RangeError', () => {
  assert.throws(() => paginate(range(5), 0, 10), RangeError);
  assert.throws(() => paginate(range(5), -1, 10), RangeError);
  assert.throws(() => paginate(range(5), 1.5, 10), RangeError);
  assert.throws(() => paginate(range(5), 1, 0), RangeError);
});

test('pageSummary caps the last position at totalItems', () => {
  assert.equal(pageSummary(paginate(range(45), 5, 10)), 'Showing 41-45 of 45');
  assert.equal(pageSummary(paginate(range(45), 2, 10)), 'Showing 11-20 of 45');
});

test('pageSummary for empty pages', () => {
  assert.equal(pageSummary(paginate(range(45), 9, 10)), 'Showing 0 of 45');
  assert.equal(pageSummary(paginate([], 1, 10)), 'Showing 0 of 0');
});
