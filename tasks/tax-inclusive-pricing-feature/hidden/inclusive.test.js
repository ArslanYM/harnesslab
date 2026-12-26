import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRegionConfig, getRegion, defineRegion, RegionError } from '../src/regions.js';
import { extractTax } from '../src/tax.js';
import { Catalog } from '../src/catalog.js';
import { buildOrder, refundFor } from '../src/order.js';
import { renderInvoice, row } from '../src/invoice.js';
import { salesReport, taxLiability } from '../src/report.js';

const catalog = new Catalog([
  { sku: 'MUG', name: 'Mug', priceCents: 1190 },
  { sku: 'BOOK', name: 'Book', priceCents: 2140, taxClass: 'reduced' },
  { sku: 'BREAD', name: 'Bread', priceCents: 300, taxClass: 'exempt' },
  { sku: 'LAMP', name: 'Lamp', priceCents: 4999 },
]);
const order = (region, request) => buildOrder(request, { catalog, region });
const rates = { standard: 10, reduced: 5, exempt: 0 };

test('region configs accept pricesIncludeTax (default false) and reject non-booleans', () => {
  assert.equal(parseRegionConfig('XX', { currency: 'USD', rates }).pricesIncludeTax, false);
  assert.equal(parseRegionConfig('XX', { currency: 'USD', rates, pricesIncludeTax: true }).pricesIncludeTax, true);
  assert.equal(getRegion('US-NY').pricesIncludeTax, false);
  assert.throws(() => parseRegionConfig('XX', { currency: 'USD', rates, pricesIncludeTax: 'yes' }),
    (e) => e instanceof RegionError && e.message === 'XX: pricesIncludeTax must be a boolean');
  assert.throws(() => parseRegionConfig('XX', { currency: 'USD', rates, pricesIncludeTax: 1 }), RegionError);
});

test('built-in DE and GB regions', () => {
  assert.deepEqual({ ...getRegion('DE'), rates: { ...getRegion('DE').rates } }, {
    code: 'DE', currency: 'EUR', rates: { standard: 19, reduced: 7, exempt: 0 }, taxShipping: true,
    taxLabel: 'VAT', freeShippingOverCents: null, pricesIncludeTax: true,
  });
  assert.deepEqual({ ...getRegion('GB'), rates: { ...getRegion('GB').rates } }, {
    code: 'GB', currency: 'GBP', rates: { standard: 20, reduced: 5, exempt: 0 }, taxShipping: true,
    taxLabel: 'VAT', freeShippingOverCents: 5000, pricesIncludeTax: true,
  });
  assert.ok(Object.isFrozen(getRegion('DE')));
});

test('extractTax returns the tax contained in a gross amount, rounded half-up', () => {
  assert.equal(extractTax(1190, 19), 190);
  assert.equal(extractTax(1000, 19), 160);
  assert.equal(extractTax(3, 20), 1);
  assert.equal(extractTax(2, 20), 0);
  assert.equal(extractTax(999, 7.25), 68);
  assert.equal(extractTax(500, 0), 0);
  assert.equal(extractTax(0, 19), 0);
  assert.throws(() => extractTax(-100, 19), RangeError);
  assert.throws(() => extractTax(10.5, 19), TypeError);
});

test('inclusive order: tax is extracted per line and not added to the total', () => {
  const o = order('DE', { items: [{ sku: 'MUG', qty: 2 }, { sku: 'BOOK', qty: 1 }] });
  assert.equal(o.pricesIncludeTax, true);
  assert.deepEqual(o.lines.map((l) => [l.netCents, l.taxRate, l.taxCents, l.exTaxCents]), [[2380, 19, 380, 2000], [2140, 7, 140, 2000]]);
  assert.equal(o.netCents, 4520);
  assert.equal(o.taxCents, 520);
  assert.deepEqual(o.taxByRate, { 7: 140, 19: 380 });
  assert.equal(o.totalCents, 4520);
  assert.equal(o.exTaxCents, 4000);
  assert.equal(o.currency, 'EUR');
});

test('inclusive order: discount is allocated first, tax is extracted from each discounted line', () => {
  const o = order('DE', { items: [{ sku: 'MUG', qty: 2 }, { sku: 'BOOK', qty: 1 }], discount: { amountCents: 1000 } });
  assert.deepEqual(o.lines.map((l) => l.discountCents), [527, 473]);
  assert.deepEqual(o.lines.map((l) => l.taxCents), [296, 109]);
  assert.deepEqual(o.lines.map((l) => l.exTaxCents), [1557, 1558]);
  assert.equal(o.taxCents, 405);
  assert.equal(o.totalCents, 3520);
  assert.equal(o.exTaxCents, 3115);
});

test('inclusive order: shipping is tax-inclusive too', () => {
  const o = order('DE', { items: [{ sku: 'LAMP', qty: 1 }, { sku: 'BREAD', qty: 2 }], shippingCents: 499 });
  assert.equal(o.shippingCents, 499);
  assert.equal(o.shippingTaxCents, 80);
  assert.deepEqual(o.lines.map((l) => [l.taxCents, l.exTaxCents]), [[798, 4201], [0, 600]]);
  assert.equal(o.taxCents, 878);
  assert.deepEqual(o.taxByRate, { 19: 878 });
  assert.equal(o.totalCents, 6098);
  assert.equal(o.exTaxCents, 5220);
});

test('free-shipping threshold compares the tax-inclusive goods total', () => {
  const charged = order('GB', { items: [{ sku: 'MUG', qty: 2 }, { sku: 'BOOK', qty: 1 }], shippingCents: 399 });
  assert.equal(charged.shippingCents, 399);
  assert.equal(charged.shippingTaxCents, 67);
  assert.deepEqual(charged.taxByRate, { 5: 102, 20: 464 });
  assert.equal(charged.totalCents, 4919);
  assert.equal(charged.currency, 'GBP');
  const free = order('GB', { items: [{ sku: 'LAMP', qty: 1 }, { sku: 'BREAD', qty: 1 }], shippingCents: 399 });
  assert.equal(free.shippingCents, 0);
  assert.equal(free.shippingTaxCents, 0);
  assert.deepEqual(free.taxByRate, { 20: 833 });
  assert.equal(free.totalCents, 5299);
});

test('custom inclusive region without shipping tax', () => {
  defineRegion('FR', { currency: 'EUR', rates: { standard: 20, reduced: 5.5, exempt: 0 }, pricesIncludeTax: true, taxLabel: 'TVA' });
  const o = order('FR', { items: [{ sku: 'BOOK', qty: 1 }], shippingCents: 600, discount: { percent: 50 } });
  assert.equal(o.discountCents, 1070);
  assert.equal(o.lines[0].taxCents, 56);
  assert.equal(o.shippingTaxCents, 0);
  assert.equal(o.taxCents, 56);
  assert.equal(o.totalCents, 1670);
  assert.equal(o.exTaxCents, 1614);
});

test('tax-exclusive orders are unchanged apart from the new fields', () => {
  const o = order('US-NY', { items: [{ sku: 'MUG', qty: 2 }], shippingCents: 599 });
  assert.equal(o.pricesIncludeTax, false);
  assert.equal(o.lines[0].taxCents, 190);
  assert.equal(o.lines[0].exTaxCents, 2380);
  assert.equal(o.shippingTaxCents, 48);
  assert.equal(o.taxCents, 238);
  assert.equal(o.totalCents, 3217);
  assert.equal(o.exTaxCents, 2979);
});

test('refunds in inclusive mode: the refund total is the gross share, tax extracted from it', () => {
  const o = order('DE', { items: [{ sku: 'MUG', qty: 2 }, { sku: 'BOOK', qty: 1 }], discount: { amountCents: 1000 } });
  assert.deepEqual(refundFor(o, 'mug', 1), { sku: 'MUG', qty: 1, netCents: 927, taxCents: 148, totalCents: 927 });
  assert.deepEqual(refundFor(o, 'MUG', 2), { sku: 'MUG', qty: 2, netCents: 1853, taxCents: 296, totalCents: 1853 });
  assert.deepEqual(refundFor(o, 'BOOK', 1), { sku: 'BOOK', qty: 1, netCents: 1667, taxCents: 109, totalCents: 1667 });
});

test('refunds in exclusive mode are unchanged', () => {
  const o = order('US-NY', { items: [{ sku: 'MUG', qty: 3 }] });
  assert.deepEqual(refundFor(o, 'MUG', 2), { sku: 'MUG', qty: 2, netCents: 2380, taxCents: 190, totalCents: 2570 });
  assert.deepEqual(refundFor(o, 'MUG', 3), { sku: 'MUG', qty: 3, netCents: 3570, taxCents: 286, totalCents: 3856 });
});

test('inclusive invoice shows the contained tax after the total', () => {
  const o = order('DE', { items: [{ sku: 'LAMP', qty: 1 }, { sku: 'BOOK', qty: 2 }], shippingCents: 499, discount: { amountCents: 999 } });
  const expected = [
    'INVOICE DE',
    row('1 x Lamp', '€49.99'),
    row('2 x Book', '€42.80'),
    '    @ €21.40 each',
    '-'.repeat(42),
    row('Subtotal', '€92.79'),
    row('Discount', '-€9.99'),
    row('Shipping', '€4.99'),
    '='.repeat(42),
    row('Total', '€87.79'),
    row('incl. VAT 7%', '€2.50'),
    row('incl. VAT 19%', '€7.92'),
  ].join('\n');
  assert.equal(renderInvoice(o), expected);
});

test('exclusive invoice layout is unchanged', () => {
  const o = order('US-NY', { items: [{ sku: 'MUG', qty: 1 }, { sku: 'BOOK', qty: 1 }], shippingCents: 500 });
  const expected = [
    'INVOICE US-NY',
    row('1 x Mug', '$11.90'),
    row('1 x Book', '$21.40'),
    '-'.repeat(42),
    row('Subtotal', '$33.30'),
    row('Shipping', '$5.00'),
    row('Sales tax 4%', '$0.86'),
    row('Sales tax 8%', '$1.35'),
    '='.repeat(42),
    row('Total', '$40.51'),
  ].join('\n');
  assert.equal(renderInvoice(o), expected);
});

test('sales report revenue excludes tax in both modes', () => {
  const de = order('DE', { items: [{ sku: 'LAMP', qty: 1 }, { sku: 'BREAD', qty: 2 }], shippingCents: 499 });
  const de2 = order('DE', { items: [{ sku: 'MUG', qty: 2 }, { sku: 'BOOK', qty: 1 }] });
  const us = order('US-NY', { items: [{ sku: 'MUG', qty: 2 }], shippingCents: 599 });
  const r = salesReport([de, us, de2]);
  assert.deepEqual(r.EUR, { orders: 2, grossCents: 6098 + 4520, taxCents: 878 + 520, revenueExTaxCents: 5220 + 4000, discountCents: 0, shippingCents: 499 });
  assert.deepEqual(r.USD, { orders: 1, grossCents: 3217, taxCents: 238, revenueExTaxCents: 2979, discountCents: 0, shippingCents: 599 });
  assert.deepEqual(taxLiability([de, de2]), { DE: { 7: 140, 19: 1258 } });
});
