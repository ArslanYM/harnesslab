import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createCart, addItem, removeItem, setQuantity, applyDiscount,
  cartSubtotal, cartTotal, itemCount,
} from '../src/cart-core.js';
import { ShoppingCart } from '../src/cart.js';
import { buildCart, summary } from '../src/checkout.js';

function deepFreeze(cart) {
  cart.items.forEach(i => Object.freeze(i));
  Object.freeze(cart.items);
  return Object.freeze(cart);
}

function sample() {
  return deepFreeze({
    items: [
      { sku: 'A', priceCents: 1000, qty: 2 },
      { sku: 'B', priceCents: 250, qty: 1 },
    ],
    discountPercent: 0,
  });
}

test('createCart returns an empty plain cart', () => {
  assert.deepEqual(createCart(), { items: [], discountPercent: 0 });
});

test('update functions work on deeply frozen carts and leave them untouched', () => {
  const cart = sample();
  const snapshot = JSON.parse(JSON.stringify(cart));
  const a = addItem(cart, 'A', 999, 3);
  const b = addItem(cart, 'C', 100);
  const c = removeItem(cart, 'A');
  const d = setQuantity(cart, 'B', 5);
  const e = applyDiscount(cart, 20);
  for (const next of [a, b, c, d, e]) assert.notEqual(next, cart);
  assert.deepEqual(cart, snapshot);
});

test('addItem merges an existing SKU, keeping the original price', () => {
  const next = addItem(sample(), 'A', 999, 3);
  assert.deepEqual(next.items, [
    { sku: 'A', priceCents: 1000, qty: 5 },
    { sku: 'B', priceCents: 250, qty: 1 },
  ]);
  const added = addItem(sample(), 'C', 100);
  assert.deepEqual(added.items[2], { sku: 'C', priceCents: 100, qty: 1 });
});

test('removeItem and setQuantity keep existing semantics', () => {
  assert.deepEqual(removeItem(sample(), 'ZZZ').items, sample().items);
  assert.deepEqual(setQuantity(sample(), 'A', 0).items, [{ sku: 'B', priceCents: 250, qty: 1 }]);
  assert.deepEqual(setQuantity(sample(), 'B', 4).items[1], { sku: 'B', priceCents: 250, qty: 4 });
});

test('errors are preserved', () => {
  assert.throws(() => addItem(sample(), 'A', 100, 0), { name: 'RangeError', message: 'Quantity must be a positive integer' });
  assert.throws(() => addItem(sample(), 'A', 100, 1.5), RangeError);
  assert.throws(() => setQuantity(sample(), 'A', -1), { name: 'RangeError', message: 'Quantity must be a non-negative integer' });
  assert.throws(() => setQuantity(sample(), 'NOPE', 1), { name: 'Error', message: 'Unknown SKU: NOPE' });
  assert.throws(() => applyDiscount(sample(), 101), { name: 'RangeError', message: 'Discount must be between 0 and 100' });
});

test('totals, rounding and counts match the class', () => {
  const cart = applyDiscount(addItem(sample(), 'C', 333), 15);
  assert.equal(cartSubtotal(cart), 2583);
  assert.equal(cartTotal(cart), 2196);
  assert.equal(itemCount(cart), 4);
  assert.equal(cart.discountPercent, 15);
});

test('ShoppingCart wraps a plain state object and replaces it on update', () => {
  const cart = new ShoppingCart();
  assert.deepEqual(cart.state, { items: [], discountPercent: 0 });
  const before = cart.state;
  assert.equal(cart.addItem('A', 500, 2), cart);
  assert.notEqual(cart.state, before);
  assert.deepEqual(before, { items: [], discountPercent: 0 });
  assert.deepEqual(cart.state, { items: [{ sku: 'A', priceCents: 500, qty: 2 }], discountPercent: 0 });
});

test('ShoppingCart accepts a frozen initial cart and keeps chainable behaviour', () => {
  const initial = sample();
  const cart = new ShoppingCart(initial)
    .addItem('A', 1, 1)
    .setQuantity('B', 2)
    .applyDiscount(10)
    .removeItem('missing');
  assert.equal(cart.subtotal(), 3500);
  assert.equal(cart.total(), 3150);
  assert.equal(cart.itemCount(), 5);
  assert.equal(initial.items[0].qty, 2);
  assert.throws(() => cart.setQuantity('X', 1), { message: 'Unknown SKU: X' });
});

test('checkout still works through the class', () => {
  const cart = buildCart([{ sku: 'A', priceCents: 1999, qty: 2 }, { sku: 'B', priceCents: 1 }], 50);
  assert.equal(summary(cart), '3 item(s), total $20.00');
});
