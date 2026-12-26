// Order lifecycle: quote -> place (reserves stock) -> confirm (commits stock) | cancel (releases stock).
import { priceLines, volumeSavings } from './pricing.js';
import { applyOrderDiscount, lookupDiscount } from './discounts.js';
import { computeTax } from './tax.js';
import { sum } from './money.js';
import { InventoryError } from './inventory.js';

export class OrderError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'OrderError';
    this.code = code;
  }
}

const STATUSES = ['pending', 'confirmed', 'cancelled', 'expired'];

export class OrderService {
  #catalog;
  #inventory;
  #clock;
  #region;
  #discountCodes;
  #orders = new Map();
  #seq = 0;

  /**
   * @param {object} deps
   * @param {import('./catalog.js').Catalog} deps.catalog
   * @param {import('./inventory.js').Inventory} deps.inventory
   * @param {{ now(): number }} deps.clock
   * @param {string} deps.region             tax region, e.g. 'US-NY'
   * @param {Record<string, object>} [deps.discountCodes]  CODE -> discount definition
   */
  constructor({ catalog, inventory, clock, region, discountCodes = {} }) {
    if (!catalog || !inventory || !clock || !region) throw new OrderError('missing dependency', 'CONFIG');
    this.#catalog = catalog;
    this.#inventory = inventory;
    this.#clock = clock;
    this.#region = region;
    this.#discountCodes = Object.fromEntries(
      Object.entries(discountCodes).map(([code, def]) => [code.trim().toUpperCase(), def]),
    );
  }

  /**
   * Price items without touching stock.
   * Returns { lines, subtotalCents, discountCents, taxCents, totalCents, volumeSavingsCents }.
   * Each line: { sku, name, taxClass, qty, unitCents, listUnitCents, subtotalCents,
   *              discountCents, netCents, taxRate, taxCents, totalCents }.
   */
  quote(items, discountCode) {
    const discount = lookupDiscount(this.#discountCodes, discountCode);
    const priced = priceLines(this.#catalog, items);
    const discounted = applyOrderDiscount(priced, discount);
    const lines = computeTax(discounted, this.#region).lines.map((line) => ({
      ...line,
      totalCents: line.netCents + line.taxCents,
    }));

    const subtotalCents = sum(lines.map((l) => l.subtotalCents));
    const discountCents = sum(lines.map((l) => l.discountCents));
    const taxCents = sum(lines.map((l) => l.taxCents));
    return {
      lines,
      subtotalCents,
      discountCents,
      taxCents,
      totalCents: subtotalCents - discountCents + taxCents,
      volumeSavingsCents: volumeSavings(lines),
    };
  }

  /** Price the items and reserve stock for them. The order stays pending until confirm(). */
  placeOrder({ customerId, items, discountCode }) {
    if (typeof customerId !== 'string' || !customerId) throw new OrderError('customerId required', 'BAD_REQUEST');
    const quote = this.quote(items, discountCode);
    const reservation = this.#inventory.reserve(quote.lines.map((l) => ({ sku: l.sku, qty: l.qty })));
    const order = {
      id: `O${++this.#seq}`,
      customerId,
      status: 'pending',
      discountCode: discountCode ? String(discountCode).trim().toUpperCase() : null,
      ...quote,
      reservationId: reservation.id,
      createdAt: this.#clock.now(),
      expiresAt: reservation.expiresAt,
      confirmedAt: null,
      cancelledAt: null,
    };
    this.#orders.set(order.id, order);
    return this.get(order.id);
  }

  #pending(orderId) {
    const order = this.#orders.get(orderId);
    if (!order) throw new OrderError(`unknown order ${orderId}`, 'NOT_FOUND');
    if (order.status !== 'pending') throw new OrderError(`order ${orderId} is ${order.status}`, 'NOT_PENDING');
    return order;
  }

  /** Payment succeeded: commit the reserved stock. An order whose reservation expired cannot be confirmed. */
  confirm(orderId) {
    const order = this.#pending(orderId);
    try {
      this.#inventory.commit(order.reservationId);
    } catch (e) {
      if (e instanceof InventoryError && e.code === 'RESERVATION_EXPIRED') {
        order.status = 'expired';
        throw new OrderError(`order ${orderId} expired before it was confirmed`, 'EXPIRED');
      }
      throw e;
    }
    order.status = 'confirmed';
    order.confirmedAt = this.#clock.now();
    return this.get(orderId);
  }

  /** Customer cancelled: give the stock back. */
  cancel(orderId) {
    const order = this.#pending(orderId);
    try {
      this.#inventory.release(order.reservationId);
    } catch (e) {
      if (!(e instanceof InventoryError && e.code === 'RESERVATION_EXPIRED')) throw e;
    }
    order.status = 'cancelled';
    order.cancelledAt = this.#clock.now();
    return this.get(orderId);
  }

  /** Mark pending orders whose reservation has run out as expired. Returns their ids. */
  expireStale() {
    this.#inventory.sweep();
    const expired = [];
    for (const order of this.#orders.values()) {
      if (order.status !== 'pending') continue;
      const r = this.#inventory.getReservation(order.reservationId);
      if (r && r.status === 'expired') {
        order.status = 'expired';
        expired.push(order.id);
      }
    }
    return expired;
  }

  get(orderId) {
    const order = this.#orders.get(orderId);
    if (!order) return null;
    return structuredClone(order);
  }

  list({ status, customerId } = {}) {
    if (status !== undefined && !STATUSES.includes(status)) throw new OrderError(`unknown status ${status}`, 'BAD_REQUEST');
    return [...this.#orders.values()]
      .filter((o) => (status === undefined || o.status === status) && (customerId === undefined || o.customerId === customerId))
      .map((o) => structuredClone(o));
  }

  /** Revenue of confirmed orders, split into net goods value and tax. */
  revenue() {
    const confirmed = [...this.#orders.values()].filter((o) => o.status === 'confirmed');
    return {
      orders: confirmed.length,
      netCents: sum(confirmed.map((o) => o.subtotalCents - o.discountCents)),
      taxCents: sum(confirmed.map((o) => o.taxCents)),
    };
  }
}
