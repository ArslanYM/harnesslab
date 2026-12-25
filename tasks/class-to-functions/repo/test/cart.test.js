import test from 'node:test';
import assert from 'node:assert/strict';
import { ShoppingCart } from '../src/cart.js';
import { createCart, addItem, cartTotal } from '../src/cart-core.js';

test('ShoppingCart totals with a discount', () => {
  const cart = new ShoppingCart().addItem('A', 1000, 2).addItem('B', 250).applyDiscount(10);
  assert.equal(cart.total(), 2025);
  assert.equal(cart.itemCount(), 3);
});

test('functional addItem returns a new cart', () => {
  const empty = createCart();
  const next = addItem(empty, 'A', 500, 2);
  assert.deepEqual(empty, { items: [], discountPercent: 0 });
  assert.equal(cartTotal(next), 1000);
});
