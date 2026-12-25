import test from 'node:test';
import assert from 'node:assert/strict';
import { cartTotal } from '../src/cart.js';
import { formatCents } from '../src/money.js';

test('subtotal of a single 29-cent item is exact', () => {
  assert.equal(cartTotal([{ priceCents: 29, qty: 1 }]).subtotalCents, 29);
});

test('formats a simple amount', () => {
  assert.equal(formatCents(1999), '$19.99');
});
