import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDate } from '../src/dates.js';

test('formats a date in December', () => {
  assert.equal(formatDate(new Date(2026, 11, 25)), '2026-12-25');
});
