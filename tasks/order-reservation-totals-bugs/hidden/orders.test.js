import test from 'node:test';
import assert from 'node:assert/strict';
import { Catalog } from '../src/catalog.js';
import { Inventory } from '../src/inventory.js';
import { OrderService, OrderError } from '../src/order-service.js';
import { unitPriceFor, priceLines } from '../src/pricing.js';
import { renderReceipt } from '../src/receipt.js';

function setup({ region = 'US-NY', ttlMs = 60_000 } = {}) {
  const clock = { t: 1_000, now() { return this.t; } };
  const catalog = new Catalog([
    { sku: 'WIDGET', name: 'Widget', priceCents: 1000, tiers: [{ minQty: 10, unitCents: 800 }, { minQty: 50, unitCents: 650 }] },
    { sku: 'BOOK', name: 'Book', priceCents: 1999, taxClass: 'reduced' },
    { sku: 'BREAD', name: 'Bread', priceCents: 349, taxClass: 'exempt' },
  ]);
  const inventory = new Inventory({ clock, ttlMs });
  inventory.receive('WIDGET', 100);
  inventory.receive('BOOK', 20);
  inventory.receive('BREAD', 30);
  const service = new OrderService({
    catalog, inventory, clock, region,
    discountCodes: { SAVE10: { type: 'percent', percent: 10 }, fiveoff: { type: 'amount', amountCents: 500, minSubtotalCents: 1000 } },
  });
  return { clock, catalog, inventory, service };
}

test('tier price applies from exactly minQty for every tier', () => {
  const { catalog } = setup();
  const w = catalog.get('WIDGET');
  assert.deepEqual([1, 9, 10, 11, 49, 50, 51, 500].map((q) => unitPriceFor(w, q)), [1000, 1000, 800, 800, 800, 650, 650, 650]);
  assert.equal(unitPriceFor(catalog.get('BOOK'), 50), 1999);
});

test('duplicate items are merged before choosing the tier', () => {
  const { catalog } = setup();
  const lines = priceLines(catalog, [{ sku: 'widget', qty: 4 }, { sku: 'BOOK', qty: 1 }, { sku: 'WIDGET', qty: 6 }]);
  assert.deepEqual(lines.map((l) => [l.sku, l.qty, l.unitCents, l.subtotalCents]), [['WIDGET', 10, 800, 8000], ['BOOK', 1, 1999, 1999]]);
});

test('tax is computed on the discounted amount (percent code)', () => {
  const { service } = setup();
  const q = service.quote([{ sku: 'WIDGET', qty: 10 }], 'save10');
  assert.equal(q.subtotalCents, 8000);
  assert.equal(q.discountCents, 800);
  assert.equal(q.lines[0].netCents, 7200);
  assert.equal(q.lines[0].taxCents, 576);
  assert.equal(q.taxCents, 576);
  assert.equal(q.totalCents, 7776);
  assert.equal(q.volumeSavingsCents, 2000);
});

test('tax per line uses each line\'s share of an amount discount', () => {
  const { service } = setup();
  const q = service.quote([{ sku: 'WIDGET', qty: 2 }, { sku: 'BOOK', qty: 1 }, { sku: 'BREAD', qty: 3 }], 'FIVEOFF');
  assert.deepEqual(q.lines.map((l) => l.discountCents), [198, 198, 104]);
  assert.deepEqual(q.lines.map((l) => l.netCents), [1802, 1801, 943]);
  assert.deepEqual(q.lines.map((l) => l.taxCents), [144, 72, 0]);
  assert.deepEqual(q.lines.map((l) => l.totalCents), [1946, 1873, 943]);
  assert.equal(q.taxCents, 216);
  assert.equal(q.totalCents, 4762);
});

test('quotes without a discount are unchanged', () => {
  const { service } = setup();
  const q = service.quote([{ sku: 'BOOK', qty: 3 }, { sku: 'BREAD', qty: 1 }]);
  assert.deepEqual(q.lines.map((l) => l.taxCents), [240, 0]);
  assert.equal(q.totalCents, 5997 + 349 + 240);
});

test('placed orders carry the corrected totals and the receipt shows them', () => {
  const { service } = setup();
  const order = service.placeOrder({ customerId: 'c1', items: [{ sku: 'WIDGET', qty: 50 }], discountCode: 'SAVE10' });
  assert.equal(order.subtotalCents, 32500);
  assert.equal(order.discountCents, 3250);
  assert.equal(order.taxCents, 2340);
  assert.equal(order.totalCents, 31590);
  const text = renderReceipt(order);
  assert.match(text, /Tax\s+\$23\.40/);
  assert.match(text, /Total\s+\$315\.90/);
});

test('confirming an order removes the goods from stock exactly once', () => {
  const { service, inventory } = setup();
  const order = service.placeOrder({ customerId: 'c1', items: [{ sku: 'WIDGET', qty: 10 }] });
  assert.equal(inventory.available('WIDGET'), 90);
  service.confirm(order.id);
  assert.equal(inventory.onHand('WIDGET'), 90);
  assert.equal(inventory.reserved('WIDGET'), 0);
  assert.equal(inventory.available('WIDGET'), 90);
  assert.deepEqual(inventory.snapshot().WIDGET, { onHand: 90, reserved: 0, available: 90 });
  assert.equal(inventory.getReservation(order.reservationId).status, 'committed');
});

test('after a confirmation other customers can buy all remaining stock', () => {
  const { service, inventory } = setup();
  const a = service.placeOrder({ customerId: 'a', items: [{ sku: 'BOOK', qty: 8 }] });
  const b = service.placeOrder({ customerId: 'b', items: [{ sku: 'BOOK', qty: 5 }] });
  service.confirm(a.id);
  assert.equal(inventory.available('BOOK'), 7);
  assert.equal(inventory.reserved('BOOK'), 5);
  const c = service.placeOrder({ customerId: 'c', items: [{ sku: 'BOOK', qty: 7 }] });
  service.confirm(b.id);
  service.confirm(c.id);
  assert.deepEqual(inventory.snapshot().BOOK, { onHand: 0, reserved: 0, available: 0 });
});

test('committed stock can be written off down to zero', () => {
  const { service, inventory } = setup();
  const o = service.placeOrder({ customerId: 'a', items: [{ sku: 'BREAD', qty: 10 }] });
  service.confirm(o.id);
  assert.equal(inventory.writeOff('BREAD', 20, 'mould'), 0);
});

test('cancelling still returns stock and expired orders cannot be confirmed', () => {
  const { service, inventory, clock } = setup({ ttlMs: 5_000 });
  const a = service.placeOrder({ customerId: 'a', items: [{ sku: 'WIDGET', qty: 30 }] });
  const b = service.placeOrder({ customerId: 'b', items: [{ sku: 'WIDGET', qty: 20 }] });
  service.cancel(a.id);
  assert.equal(inventory.available('WIDGET'), 80);
  clock.t += 5_000;
  assert.equal(inventory.available('WIDGET'), 100);
  assert.throws(() => service.confirm(b.id), (e) => e instanceof OrderError && e.code === 'EXPIRED');
  assert.equal(service.get(b.id).status, 'expired');
  assert.deepEqual(inventory.snapshot().WIDGET, { onHand: 100, reserved: 0, available: 100 });
});

test('revenue and stock agree after a mixed day of orders', () => {
  const { service, inventory, clock } = setup();
  const a = service.placeOrder({ customerId: 'a', items: [{ sku: 'WIDGET', qty: 10 }, { sku: 'BREAD', qty: 2 }], discountCode: 'fiveoff' });
  clock.t += 1_000;
  const b = service.placeOrder({ customerId: 'b', items: [{ sku: 'WIDGET', qty: 1 }] });
  service.confirm(a.id);
  service.confirm(b.id);
  assert.deepEqual(a.lines.map((l) => l.discountCents), [460, 40]);
  assert.deepEqual(a.lines.map((l) => l.taxCents), [603, 0]);
  assert.deepEqual(service.revenue(), { orders: 2, netCents: 8698 - 500 + 1000, taxCents: 603 + 80 });
  assert.deepEqual(inventory.snapshot(), {
    BOOK: { onHand: 20, reserved: 0, available: 20 },
    BREAD: { onHand: 28, reserved: 0, available: 28 },
    WIDGET: { onHand: 89, reserved: 0, available: 89 },
  });
});
