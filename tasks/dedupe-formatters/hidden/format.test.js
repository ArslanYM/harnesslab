import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { formatIsoDate, formatLongDate, formatCurrency, formatPercent } from '../src/format.js';
import { renderInvoice } from '../src/invoice.js';
import { renderReport } from '../src/report.js';
import { renderReminder } from '../src/email.js';

const utc = (y, m, d, h = 0) => new Date(Date.UTC(y, m, d, h));

test('formatIsoDate uses UTC and zero-pads', () => {
  assert.equal(formatIsoDate(utc(2026, 0, 5)), '2026-01-05');
  assert.equal(formatIsoDate(utc(2026, 11, 31, 23)), '2026-12-31');
});

test('formatLongDate', () => {
  assert.equal(formatLongDate(utc(2026, 0, 5)), 'Jan 5, 2026');
  assert.equal(formatLongDate(utc(2027, 8, 30, 23)), 'Sep 30, 2027');
});

test('formatCurrency default (minus) style', () => {
  assert.equal(formatCurrency(0), '$0.00');
  assert.equal(formatCurrency(7), '$0.07');
  assert.equal(formatCurrency(123456), '$1,234.56');
  assert.equal(formatCurrency(123456789), '$1,234,567.89');
  assert.equal(formatCurrency(-500), '-$5.00');
  assert.equal(formatCurrency(-100000, { negative: 'minus' }), '-$1,000.00');
});

test('formatCurrency parens style', () => {
  assert.equal(formatCurrency(-500, { negative: 'parens' }), '($5.00)');
  assert.equal(formatCurrency(-123456789, { negative: 'parens' }), '($1,234,567.89)');
  assert.equal(formatCurrency(2500, { negative: 'parens' }), '$25.00');
});

test('formatPercent', () => {
  assert.equal(formatPercent(0.125), '12.5%');
  assert.equal(formatPercent(-0.5), '-50.0%');
  assert.equal(formatPercent(0), '0.0%');
});

test('invoice output is unchanged', () => {
  const s = renderInvoice({
    number: 7,
    issued: utc(2026, 9, 1),
    lines: [{ label: 'Plan', cents: 1999999 }, { label: 'Credit', cents: -2000050 }],
  });
  assert.equal(s, 'Invoice #7 (2026-10-01)\n  Plan: $19,999.99\n  Credit: -$20,000.50\nTotal: -$0.51');
});

test('report output is unchanged', () => {
  const s = renderReport({ from: utc(2026, 1, 1), to: utc(2026, 1, 28), revenueCents: 112500, previousCents: 100000 });
  assert.equal(s, 'Revenue 2026-02-01 to 2026-02-28\nThis period: $1,125.00\nPrevious: $1,000.00\nChange: 12.5%');
  const neg = renderReport({ from: utc(2026, 2, 1), to: utc(2026, 2, 31), revenueCents: -4500, previousCents: 9000 });
  assert.equal(neg, 'Revenue 2026-03-01 to 2026-03-31\nThis period: ($45.00)\nPrevious: $90.00\nChange: -150.0%');
});

test('reminder output is unchanged', () => {
  assert.equal(
    renderReminder({ name: 'Bo', dueDate: utc(2026, 11, 25), balanceCents: 1234567 }),
    'Hi Bo, your balance of $12,345.67 is due on Dec 25, 2026.'
  );
  assert.equal(
    renderReminder({ name: 'Cy', dueDate: utc(2026, 6, 4), balanceCents: -250 }),
    'Hi Cy, your balance of -$2.50 is due on Jul 4, 2026.'
  );
});

test('callers import from ./format.js', () => {
  for (const file of ['invoice.js', 'report.js', 'email.js']) {
    const src = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
    assert.match(src, /from\s+['"]\.\/format(\.js)?['"]/, `${file} should import from ./format.js`);
  }
});
