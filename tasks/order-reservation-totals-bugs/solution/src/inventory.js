// Stock levels and time-limited stock reservations.
//
// Every SKU has an on-hand quantity (physically in the warehouse) and a reserved
// quantity (held for orders that have not been confirmed yet).
//   available = onHand - reserved
// A reservation holds stock for `ttlMs` milliseconds. When it expires the stock is
// returned automatically (lazily, the next time the inventory is touched).
// Committing a reservation means the goods have been sold: they leave on-hand stock
// and the reservation stops holding anything.

export class InventoryError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'InventoryError';
    this.code = code;
  }
}

export class OutOfStockError extends InventoryError {
  constructor(sku, requested, available) {
    super(`only ${available} of ${sku} available, ${requested} requested`, 'OUT_OF_STOCK');
    this.name = 'OutOfStockError';
    this.sku = sku;
    this.requested = requested;
    this.available = available;
  }
}

const DEFAULT_TTL_MS = 15 * 60 * 1000;

function checkQty(qty, label = 'quantity') {
  if (!Number.isInteger(qty) || qty < 1) throw new InventoryError(`${label} must be a positive integer, got ${qty}`, 'BAD_QTY');
}

const key = (sku) => String(sku).trim().toUpperCase();

export class Inventory {
  #clock;
  #ttlMs;
  #stock = new Map(); // sku -> { onHand, reserved }
  #reservations = new Map(); // id -> reservation
  #log = [];
  #seq = 0;

  /**
   * @param {{ clock: { now(): number }, ttlMs?: number }} options
   */
  constructor({ clock, ttlMs = DEFAULT_TTL_MS } = {}) {
    if (!clock || typeof clock.now !== 'function') throw new InventoryError('inventory needs a clock', 'NO_CLOCK');
    if (!Number.isInteger(ttlMs) || ttlMs <= 0) throw new InventoryError('ttlMs must be a positive integer', 'BAD_TTL');
    this.#clock = clock;
    this.#ttlMs = ttlMs;
  }

  #entry(sku) {
    const k = key(sku);
    let e = this.#stock.get(k);
    if (!e) {
      e = { onHand: 0, reserved: 0 };
      this.#stock.set(k, e);
    }
    return e;
  }

  #record(type, details) {
    this.#log.push({ at: this.#clock.now(), type, ...details });
  }

  /** Return the stock of every held reservation whose expiry time has been reached. */
  #expireDue() {
    const now = this.#clock.now();
    const expired = [];
    for (const r of this.#reservations.values()) {
      if (r.status !== 'held' || r.expiresAt > now) continue;
      for (const item of r.items) this.#entry(item.sku).reserved -= item.qty;
      r.status = 'expired';
      expired.push(r.id);
      this.#record('expire', { reservationId: r.id });
    }
    return expired;
  }

  #held(id) {
    this.#expireDue();
    const r = this.#reservations.get(id);
    if (!r) throw new InventoryError(`unknown reservation ${id}`, 'UNKNOWN_RESERVATION');
    if (r.status === 'expired') throw new InventoryError(`reservation ${id} has expired`, 'RESERVATION_EXPIRED');
    if (r.status !== 'held') throw new InventoryError(`reservation ${id} is already ${r.status}`, 'RESERVATION_CLOSED');
    return r;
  }

  /** Goods arriving at the warehouse. */
  receive(sku, qty) {
    checkQty(qty);
    this.#entry(sku).onHand += qty;
    this.#record('receive', { sku: key(sku), qty });
    return this.onHand(sku);
  }

  /** Stock-take correction (damage, loss). On-hand may not drop below what is reserved. */
  writeOff(sku, qty, reason = 'unspecified') {
    checkQty(qty);
    this.#expireDue();
    const e = this.#entry(sku);
    if (e.onHand - qty < e.reserved) {
      throw new InventoryError(`cannot write off ${qty} of ${key(sku)}: stock is reserved`, 'RESERVED_STOCK');
    }
    e.onHand -= qty;
    this.#record('write-off', { sku: key(sku), qty, reason });
    return e.onHand;
  }

  onHand(sku) {
    return this.#stock.get(key(sku))?.onHand ?? 0;
  }

  reserved(sku) {
    this.#expireDue();
    return this.#stock.get(key(sku))?.reserved ?? 0;
  }

  available(sku) {
    this.#expireDue();
    const e = this.#stock.get(key(sku));
    return e ? e.onHand - e.reserved : 0;
  }

  /**
   * Reserve all items or nothing. items: [{ sku, qty }] (a SKU may appear more than once).
   * Returns a copy of the reservation: { id, items, createdAt, expiresAt, status }.
   */
  reserve(items, { ttlMs = this.#ttlMs } = {}) {
    if (!Array.isArray(items) || items.length === 0) throw new InventoryError('nothing to reserve', 'EMPTY');
    const wanted = new Map();
    for (const item of items) {
      checkQty(item.qty);
      wanted.set(key(item.sku), (wanted.get(key(item.sku)) ?? 0) + item.qty);
    }
    this.#expireDue();
    for (const [sku, qty] of wanted) {
      const free = this.available(sku);
      if (qty > free) throw new OutOfStockError(sku, qty, free);
    }
    const now = this.#clock.now();
    const reservation = {
      id: `R${++this.#seq}`,
      items: [...wanted].map(([sku, qty]) => ({ sku, qty })),
      createdAt: now,
      expiresAt: now + ttlMs,
      status: 'held',
    };
    for (const item of reservation.items) this.#entry(item.sku).reserved += item.qty;
    this.#reservations.set(reservation.id, reservation);
    this.#record('reserve', { reservationId: reservation.id });
    return this.getReservation(reservation.id);
  }

  /** Push a held reservation's expiry further out (measured from now). */
  extend(id, ttlMs = this.#ttlMs) {
    const r = this.#held(id);
    r.expiresAt = this.#clock.now() + ttlMs;
    this.#record('extend', { reservationId: id });
    return this.getReservation(id);
  }

  /** Give the reserved stock back (order cancelled). */
  release(id) {
    const r = this.#held(id);
    for (const item of r.items) this.#entry(item.sku).reserved -= item.qty;
    r.status = 'released';
    this.#record('release', { reservationId: id });
    return this.getReservation(id);
  }

  /** The reserved goods were sold: remove them from stock. */
  commit(id) {
    const r = this.#held(id);
    for (const item of r.items) {
      const e = this.#entry(item.sku);
      e.onHand -= item.qty;
      e.reserved -= item.qty;
    }
    r.status = 'committed';
    this.#record('commit', { reservationId: id });
    return this.getReservation(id);
  }

  /** Expire everything that is due now; returns the ids that expired. */
  sweep() {
    return this.#expireDue();
  }

  getReservation(id) {
    const r = this.#reservations.get(id);
    if (!r) return null;
    return { ...r, items: r.items.map((i) => ({ ...i })) };
  }

  activeReservations() {
    this.#expireDue();
    return [...this.#reservations.values()].filter((r) => r.status === 'held').map((r) => this.getReservation(r.id));
  }

  snapshot() {
    this.#expireDue();
    const out = {};
    for (const [sku, e] of [...this.#stock].sort(([a], [b]) => a.localeCompare(b))) {
      out[sku] = { onHand: e.onHand, reserved: e.reserved, available: e.onHand - e.reserved };
    }
    return out;
  }

  history() {
    return this.#log.map((entry) => ({ ...entry }));
  }
}
