import test from 'node:test';
import assert from 'node:assert/strict';
import { Catalog } from '../src/catalog.js';
import { buildOrder } from '../src/order.js';

const catalog = new Catalog([
  { sku: 'MUG', name: 'Mug', priceCents: 1190 },
  { sku: 'BOOK', name: 'Book', priceCents: 2140, taxClass: 'reduced' },
]);

test('tax-exclusive region adds tax on top', () => {
  const o = buildOrder({ items: [{ sku: 'MUG', qty: 2 }] }, { catalog, region: 'US-NY' });
  assert.equal(o.taxCents, 190);
  assert.equal(o.totalCents, 2570);
});

test('DE prices include VAT: tax is extracted, not added', () => {
  const o = buildOrder({ items: [{ sku: 'MUG', qty: 1 }, { sku: 'BOOK', qty: 1 }] }, { catalog, region: 'DE' });
  assert.deepEqual(o.lines.map((l) => l.taxCents), [190, 140]);
  assert.equal(o.taxCents, 330);
  assert.equal(o.totalCents, 3330);
});
