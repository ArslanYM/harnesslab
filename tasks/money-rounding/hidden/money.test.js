import test from 'node:test';
import assert from 'node:assert/strict';
import { percentOf, formatCents } from '../src/money.js';
import { cartTotal, receiptLine } from '../src/cart.js';

test('percentOf rounds half away from zero for positive amounts', () => {
  assert.equal(percentOf(1050, 15), 158);
  assert.equal(percentOf(1049, 10), 105);
  assert.equal(percentOf(1000, 25), 250);
});

test('percentOf rounds half away from zero for negative amounts', () => {
  assert.equal(percentOf(-1050, 15), -158);
  assert.equal(percentOf(-125, 10), -13);
  assert.equal(percentOf(-124, 10), -12);
});

test('formatCents pads cents and handles zero', () => {
  assert.equal(formatCents(0), '$0.00');
  assert.equal(formatCents(5), '$0.05');
  assert.equal(formatCents(1999), '$19.99');
});

test('formatCents uses thousands separators', () => {
  assert.equal(formatCents(123456), '$1,234.56');
  assert.equal(formatCents(100000000), '$1,000,000.00');
  assert.equal(formatCents(99999), '$999.99');
});

test('formatCents puts the minus sign before the dollar sign', () => {
  assert.equal(formatCents(-250), '-$2.50');
  assert.equal(formatCents(-123456), '-$1,234.56');
});

test('cartTotal subtotals are exact integer cents', () => {
  assert.deepEqual(cartTotal([{ priceCents: 29, qty: 1 }]), { subtotalCents: 29, discountCents: 0, totalCents: 29 });
  assert.equal(cartTotal([{ priceCents: 70, qty: 1 }, { priceCents: 10, qty: 1 }]).subtotalCents, 80);
  assert.equal(cartTotal([{ priceCents: 1999, qty: 3 }, { priceCents: 57, qty: 7 }]).subtotalCents, 6396);
});

test('cartTotal applies the discount with the stated rounding', () => {
  assert.deepEqual(cartTotal([{ priceCents: 350, qty: 3 }], 15), {
    subtotalCents: 1050,
    discountCents: 158,
    totalCents: 892,
  });
});

test('receiptLine formats every amount', () => {
  assert.equal(
    receiptLine([{ priceCents: 115, qty: 1000 }, { priceCents: 1, qty: 3 }], 10),
    'Subtotal $1,150.03 · Discount $115.00 · Total $1,035.03',
  );
});
