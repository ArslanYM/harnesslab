import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDate, addDays } from '../src/dates.js';
import { renderInvoice } from '../src/invoice.js';

test('pads month and day', () => {
  assert.equal(formatDate(new Date(2026, 0, 5)), '2026-01-05');
  assert.equal(formatDate(new Date(2026, 8, 30)), '2026-09-30');
});
test('formats December correctly (no off-by-one)', () => {
  assert.equal(formatDate(new Date(2026, 11, 25)), '2026-12-25');
});
test('addDays rolls over months and years', () => {
  assert.equal(formatDate(addDays(new Date(2026, 0, 30), 3)), '2026-02-02');
  assert.equal(formatDate(addDays(new Date(2026, 11, 30), 5)), '2027-01-04');
});
test('addDays supports negative n', () => {
  assert.equal(formatDate(addDays(new Date(2026, 2, 1), -1)), '2026-02-28');
});
test('addDays does not mutate its input', () => {
  const d = new Date(2026, 5, 10);
  addDays(d, 7);
  assert.equal(formatDate(d), '2026-06-10');
});
test('invoice shows issue and due dates independently', () => {
  const s = renderInvoice({ issued: new Date(2026, 0, 28), termsDays: 7, totalCents: 1999 });
  assert.equal(s, 'Issued 2026-01-28 · Due 2026-02-04 · USD 19.99');
});
