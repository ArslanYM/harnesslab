import test from 'node:test';
import assert from 'node:assert/strict';
import { applyPromotions, validatePromotion, isActive, PromotionError } from '../src/promotions.js';
import { Catalog } from '../src/catalog.js';
import { Cart } from '../src/cart.js';
import { checkout } from '../src/checkout.js';

const L = (sku, category, qty, unitCents, extra = {}) => ({ sku, category, qty, unitCents, ...extra });
const code = (fn) => {
  try { fn(); } catch (e) {
    assert.ok(e instanceof PromotionError, `expected PromotionError, got ${e?.name}`);
    assert.equal(e.name, 'PromotionError');
    return e.code;
  }
  assert.fail('expected a PromotionError');
};

test('validatePromotion returns the same object when valid', () => {
  const p = { id: 'p', type: 'percent', percent: 100, skus: ['A'], categories: [], priority: -5, code: 'X', exclusive: false, startsAt: 1, endsAt: 2 };
  assert.equal(validatePromotion(p), p);
  const f = { id: 'f', type: 'fixed_order', amountCents: 1, minSubtotalCents: 0 };
  assert.equal(validatePromotion(f), f);
  const b = { id: 'b', type: 'buy_x_get_y', sku: 'A', buy: 1, get: 1 };
  assert.equal(validatePromotion(b), b);
});

test('validatePromotion error codes', () => {
  assert.equal(code(() => validatePromotion(null)), 'INVALID_ID');
  assert.equal(code(() => validatePromotion({ id: '', type: 'percent', percent: 5 })), 'INVALID_ID');
  assert.equal(code(() => validatePromotion([])), 'INVALID_ID');
  assert.equal(code(() => validatePromotion({ id: 'a', type: 'percent', percent: 0 })), 'INVALID_PERCENT');
  assert.equal(code(() => validatePromotion({ id: 'a', type: 'percent', percent: 100.5 })), 'INVALID_PERCENT');
  assert.equal(code(() => validatePromotion({ id: 'a', type: 'percent', percent: '10' })), 'INVALID_PERCENT');
  assert.equal(code(() => validatePromotion({ id: 'a', type: 'percent', percent: 10, skus: 'A' })), 'INVALID_TARGET');
  assert.equal(code(() => validatePromotion({ id: 'a', type: 'fixed_order', amountCents: 0 })), 'INVALID_AMOUNT');
  assert.equal(code(() => validatePromotion({ id: 'a', type: 'fixed_order', amountCents: 10.5 })), 'INVALID_AMOUNT');
  assert.equal(code(() => validatePromotion({ id: 'a', type: 'fixed_order', amountCents: 10, minSubtotalCents: -1 })), 'INVALID_AMOUNT');
  assert.equal(code(() => validatePromotion({ id: 'a', type: 'fixed_order', amountCents: 10, categories: [1] })), 'INVALID_TARGET');
  assert.equal(code(() => validatePromotion({ id: 'a', type: 'buy_x_get_y', buy: 1, get: 1 })), 'INVALID_TARGET');
  assert.equal(code(() => validatePromotion({ id: 'a', type: 'buy_x_get_y', sku: 'A', buy: 0, get: 1 })), 'INVALID_QUANTITY');
  assert.equal(code(() => validatePromotion({ id: 'a', type: 'buy_x_get_y', sku: 'A', buy: 2, get: 1.5 })), 'INVALID_QUANTITY');
});

test('validatePromotion checks window, priority, code and exclusive; error carries promotionId', () => {
  const base = { id: 'w', type: 'percent', percent: 5 };
  assert.equal(code(() => validatePromotion({ ...base, startsAt: 10, endsAt: 10 })), 'INVALID_WINDOW');
  assert.equal(code(() => validatePromotion({ ...base, endsAt: Infinity })), 'INVALID_WINDOW');
  assert.equal(code(() => validatePromotion({ ...base, startsAt: '2026-01-01' })), 'INVALID_WINDOW');
  assert.equal(code(() => validatePromotion({ ...base, priority: 1.5 })), 'INVALID_PRIORITY');
  assert.equal(code(() => validatePromotion({ ...base, code: '   ' })), 'INVALID_CODE');
  assert.equal(code(() => validatePromotion({ ...base, exclusive: 'yes' })), 'INVALID_EXCLUSIVE');
  try { validatePromotion({ ...base, priority: 'high' }); } catch (e) { assert.equal(e.promotionId, 'w'); }
  try { validatePromotion({ type: 'percent' }); } catch (e) { assert.equal(e.promotionId, null); }
});

test('validation rules are checked in the stated order', () => {
  assert.equal(code(() => validatePromotion({ id: 'o', type: 'percent', percent: 500, priority: 'x' })), 'INVALID_PERCENT');
  assert.equal(code(() => validatePromotion({ id: 'o', type: 'nope', percent: 500 })), 'INVALID_TYPE');
  assert.equal(code(() => validatePromotion({ id: 'o', type: 'percent', percent: 5, endsAt: 1, startsAt: 2, priority: 'x' })), 'INVALID_WINDOW');
});

test('percent targets match skus or categories case-insensitively and round half-up per line', () => {
  const lines = [L('MUG', 'kitchen', 1, 1005), L('TEA', 'food', 1, 999), L('PEN', 'office', 1, 100)];
  const r = applyPromotions(lines, [{ id: 'p', type: 'percent', percent: 10, skus: ['pen'], categories: ['KITCHEN'] }], { now: 0 });
  assert.deepEqual(r.lines.map((l) => l.discountCents), [101, 0, 10]);
  assert.deepEqual(r.lines.map((l) => l.netCents), [904, 999, 90]);
  assert.equal(r.subtotalCents, 2104);
  assert.equal(r.discountCents, 111);
  assert.equal(r.netCents, 1993);
});

test('output lines keep every input property and the inputs are not mutated', () => {
  const lines = [L('MUG', 'kitchen', 2, 1000, { name: 'Mug', taxClass: 'standard' })];
  const promos = [{ id: 'p', type: 'percent', percent: 50, label: 'Half price' }];
  const snapshot = JSON.stringify({ lines, promos });
  const r = applyPromotions(lines, promos, { now: 0 });
  assert.deepEqual(r.lines[0], { sku: 'MUG', category: 'kitchen', qty: 2, unitCents: 1000, name: 'Mug', taxClass: 'standard', subtotalCents: 2000, discountCents: 1000, netCents: 1000 });
  assert.deepEqual(r.applied, [{ id: 'p', label: 'Half price', discountCents: 1000 }]);
  assert.equal(JSON.stringify({ lines, promos }), snapshot);
});

test('fixed_order allocates over eligible lines by remaining amount, capped at the eligible total', () => {
  const lines = [L('A', 'x', 1, 600), L('B', 'x', 1, 300), L('C', 'y', 1, 100)];
  let r = applyPromotions(lines, [{ id: 'f', type: 'fixed_order', amountCents: 100 }], { now: 0 });
  assert.deepEqual(r.lines.map((l) => l.discountCents), [60, 30, 10]);
  r = applyPromotions(lines, [{ id: 'f', type: 'fixed_order', amountCents: 100, categories: ['x'] }], { now: 0 });
  assert.deepEqual(r.lines.map((l) => l.discountCents), [67, 33, 0]);
  r = applyPromotions(lines, [{ id: 'f', type: 'fixed_order', amountCents: 5000, skus: ['C'] }], { now: 0 });
  assert.deepEqual(r.lines.map((l) => l.discountCents), [0, 0, 100]);
  assert.deepEqual(r.applied, [{ id: 'f', label: 'f', discountCents: 100 }]);
});

test('fixed_order minimum is measured on the remaining amount after earlier promotions', () => {
  const lines = [L('A', 'x', 2, 1000)];
  const promos = [
    { id: 'pct', type: 'percent', percent: 10, priority: 1 },
    { id: 'five-off-20', type: 'fixed_order', amountCents: 500, minSubtotalCents: 2000, priority: 2 },
  ];
  let r = applyPromotions(lines, promos, { now: 0 });
  assert.equal(r.discountCents, 200);
  assert.deepEqual(r.applied.map((a) => a.id), ['pct']);
  r = applyPromotions(lines, [{ ...promos[0], priority: 3 }, promos[1]], { now: 0 });
  assert.equal(r.discountCents, 500 + 150);
  assert.deepEqual(r.applied.map((a) => a.id), ['five-off-20', 'pct']);
});

test('buy_x_get_y counts complete groups only and matches the sku case-insensitively', () => {
  const promo = { id: 'b', type: 'buy_x_get_y', sku: 'tea', buy: 3, get: 2 };
  const qtys = [4, 5, 9, 10, 11];
  const discounts = qtys.map((q) => applyPromotions([L('TEA', 'f', q, 250)], [promo], { now: 0 }).lines[0].discountCents);
  assert.deepEqual(discounts, [0, 500, 500, 1000, 1000]);
});

test('promotions apply by priority (default 100), ties in array order, each on the remaining amount', () => {
  const lines = [L('A', 'x', 1, 1000)];
  const promos = [
    { id: 'tenoff', type: 'fixed_order', amountCents: 100 },
    { id: 'half', type: 'percent', percent: 50, priority: 100 },
    { id: 'early', type: 'percent', percent: 10, priority: 99 },
  ];
  const r = applyPromotions(lines, promos, { now: 0 });
  assert.deepEqual(r.applied, [
    { id: 'early', label: 'early', discountCents: 100 },
    { id: 'tenoff', label: 'tenoff', discountCents: 100 },
    { id: 'half', label: 'half', discountCents: 400 },
  ]);
  assert.equal(r.netCents, 400);
});

test('net never goes below zero and zero-discount promotions are not listed', () => {
  const lines = [L('A', 'x', 3, 100)];
  const promos = [
    { id: 'b', type: 'buy_x_get_y', sku: 'A', buy: 1, get: 1 },
    { id: 'all', type: 'percent', percent: 100 },
    { id: 'more', type: 'percent', percent: 100 },
    { id: 'fix', type: 'fixed_order', amountCents: 50 },
  ];
  const r = applyPromotions(lines, promos, { now: 0 });
  assert.deepEqual(r.applied.map((a) => [a.id, a.discountCents]), [['b', 100], ['all', 200]]);
  assert.equal(r.lines[0].netCents, 0);
  assert.equal(r.discountCents, 300);
});

test('time window: active from startsAt inclusive until endsAt exclusive', () => {
  const p = { id: 'w', type: 'percent', percent: 10, startsAt: 1000, endsAt: 2000 };
  assert.equal(isActive(p, 999), false);
  assert.equal(isActive(p, 1000), true);
  assert.equal(isActive(p, 1999), true);
  assert.equal(isActive(p, 2000), false);
  const r = applyPromotions([L('A', 'x', 1, 1000)], [p], { now: 2000 });
  assert.deepEqual(r.applied, []);
  assert.equal(r.discountCents, 0);
});

test('coupon codes: case-insensitive, trimmed; unmatchedCodes lists unknown codes uppercased and deduplicated', () => {
  const promos = [
    { id: 'c', type: 'percent', percent: 20, code: 'Save20' },
    { id: 'old', type: 'percent', percent: 50, code: 'EXPIRED', endsAt: 100 },
  ];
  assert.equal(isActive(promos[0], 0, [' save20 ']), true);
  assert.equal(isActive(promos[0], 0, []), false);
  const r = applyPromotions([L('A', 'x', 1, 1000)], promos, { now: 500, couponCodes: ['bogus', ' SAVE20', 'expired', 'BOGUS', '  '] });
  assert.equal(r.discountCents, 200);
  assert.deepEqual(r.unmatchedCodes, ['BOGUS', 'EXPIRED']);
  const none = applyPromotions([L('A', 'x', 1, 1000)], promos, { now: 500 });
  assert.equal(none.discountCents, 0);
  assert.deepEqual(none.unmatchedCodes, []);
});

test('exclusive promotions: the best single exclusive beats the stack only when strictly better', () => {
  const lines = [L('A', 'x', 1, 1000)];
  const stack = [
    { id: 's1', type: 'percent', percent: 10 },
    { id: 's2', type: 'fixed_order', amountCents: 100 },
  ];
  let r = applyPromotions(lines, [...stack, { id: 'x30', type: 'percent', percent: 30, exclusive: true }, { id: 'x25', type: 'percent', percent: 25, exclusive: true }], { now: 0 });
  assert.deepEqual(r.applied, [{ id: 'x30', label: 'x30', discountCents: 300 }]);
  assert.equal(r.lines[0].discountCents, 300);
  r = applyPromotions(lines, [...stack, { id: 'x19', type: 'fixed_order', amountCents: 190, exclusive: true }], { now: 0 });
  assert.deepEqual(r.applied.map((a) => a.id), ['s1', 's2']);
  r = applyPromotions(lines, [{ id: 'e1', type: 'fixed_order', amountCents: 200, exclusive: true, priority: 5 }, { id: 'e2', type: 'percent', percent: 20, exclusive: true, priority: 1 }], { now: 0 });
  assert.deepEqual(r.applied.map((a) => a.id), ['e2']);
});

test('a coupon that matched but lost to an exclusive deal is not reported as unmatched', () => {
  const lines = [L('A', 'x', 1, 1000)];
  const r = applyPromotions(lines, [
    { id: 'c', type: 'percent', percent: 5, code: 'FIVE' },
    { id: 'x', type: 'percent', percent: 40, exclusive: true },
  ], { now: 0, couponCodes: ['five'] });
  assert.deepEqual(r.applied.map((a) => a.id), ['x']);
  assert.deepEqual(r.unmatchedCodes, []);
});

test('applyPromotions validates its inputs', () => {
  assert.throws(() => applyPromotions([], [], {}), TypeError);
  assert.throws(() => applyPromotions([], [], { now: NaN }), TypeError);
  assert.equal(code(() => applyPromotions([], [{ id: 'a', type: 'percent', percent: 5 }, { id: 'a', type: 'percent', percent: 6 }], { now: 0 })), 'DUPLICATE_ID');
  assert.equal(code(() => applyPromotions([], [{ id: 'a', type: 'percent', percent: 5, startsAt: 10 ** 15 }, { id: 'b', type: 'percent' }], { now: 0 })), 'INVALID_PERCENT');
  const empty = applyPromotions([], [], { now: 0 });
  assert.deepEqual(empty, { lines: [], applied: [], subtotalCents: 0, discountCents: 0, netCents: 0, unmatchedCodes: [] });
});

test('checkout uses the engine end to end', () => {
  const catalog = new Catalog([
    { sku: 'MUG', name: 'Mug', priceCents: 1200, category: 'kitchen' },
    { sku: 'TEA', name: 'Tea', priceCents: 450, category: 'food', taxClass: 'reduced' },
  ]);
  const cart = new Cart(catalog).add('MUG', 2).add('TEA', 3).addCode('mugs');
  const order = checkout(cart, {
    region: 'US-NY',
    now: 50,
    promotions: [
      { id: 'mug15', label: 'Mug week', type: 'percent', percent: 15, categories: ['kitchen'], code: 'MUGS' },
      { id: 'tea', type: 'buy_x_get_y', sku: 'TEA', buy: 2, get: 1 },
    ],
  });
  assert.deepEqual(order.lines.map((l) => l.netCents), [2040, 900]);
  assert.deepEqual(order.promotions, [
    { id: 'mug15', label: 'Mug week', discountCents: 360 },
    { id: 'tea', label: 'tea', discountCents: 450 },
  ]);
  assert.equal(order.taxCents, 163 + 36);
  assert.equal(order.totalCents, 2940 + 199);
  assert.deepEqual(order.warnings, []);
});
