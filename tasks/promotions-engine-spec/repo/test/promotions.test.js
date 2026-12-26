import test from 'node:test';
import assert from 'node:assert/strict';
import { applyPromotions, validatePromotion, PromotionError } from '../src/promotions.js';

const lines = [
  { sku: 'MUG', category: 'kitchen', qty: 2, unitCents: 1000 },
  { sku: 'TEA', category: 'food', qty: 1, unitCents: 500 },
];

test('a percent promotion without targets discounts every line', () => {
  const r = applyPromotions(lines, [{ id: 'all10', type: 'percent', percent: 10 }], { now: 0 });
  assert.deepEqual(r.lines.map((l) => l.discountCents), [200, 50]);
  assert.equal(r.netCents, 2250);
  assert.deepEqual(r.applied, [{ id: 'all10', label: 'all10', discountCents: 250 }]);
});

test('buy 2 get 1 makes every third unit free', () => {
  const r = applyPromotions([{ sku: 'TEA', category: 'food', qty: 7, unitCents: 300 }],
    [{ id: 'b2g1', type: 'buy_x_get_y', sku: 'TEA', buy: 2, get: 1 }], { now: 0 });
  assert.equal(r.lines[0].discountCents, 600);
});

test('unknown promotion types are rejected', () => {
  assert.throws(() => validatePromotion({ id: 'x', type: 'mystery' }),
    (e) => e instanceof PromotionError && e.code === 'INVALID_TYPE');
});
