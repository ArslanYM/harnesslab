import test from 'node:test';
import assert from 'node:assert/strict';
import { Catalog } from '../src/catalog.js';
import { Inventory } from '../src/inventory.js';
import { OrderService } from '../src/order-service.js';

function setup() {
  const clock = { t: 0, now() { return this.t; } };
  const catalog = new Catalog([
    { sku: 'WIDGET', name: 'Widget', priceCents: 1000, tiers: [{ minQty: 10, unitCents: 800 }] },
  ]);
  const inventory = new Inventory({ clock, ttlMs: 60_000 });
  inventory.receive('WIDGET', 100);
  const service = new OrderService({ catalog, inventory, clock, region: 'US-DE' });
  return { clock, inventory, service };
}

test('below the tier minimum the base price applies', () => {
  const { service } = setup();
  assert.equal(service.quote([{ sku: 'WIDGET', qty: 9 }]).lines[0].unitCents, 1000);
});

test('buying exactly the tier minimum gets the tier price', () => {
  const { service } = setup();
  const q = service.quote([{ sku: 'WIDGET', qty: 10 }]);
  assert.equal(q.lines[0].unitCents, 800);
  assert.equal(q.totalCents, 8000);
});

test('placing an order reserves stock', () => {
  const { service, inventory } = setup();
  service.placeOrder({ customerId: 'c1', items: [{ sku: 'WIDGET', qty: 3 }] });
  assert.equal(inventory.available('WIDGET'), 97);
});
