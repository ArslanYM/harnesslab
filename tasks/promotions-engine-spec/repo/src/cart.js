// Shopping cart: quantities per SKU, resolved against the catalog into priced lines.
import { CatalogError } from './catalog.js';

export class CartError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CartError';
  }
}

const MAX_QTY_PER_LINE = 999;

function checkQty(qty) {
  if (!Number.isInteger(qty) || qty < 0) throw new CartError(`quantity must be a non-negative integer, got ${qty}`);
  if (qty > MAX_QTY_PER_LINE) throw new CartError(`quantity ${qty} exceeds the per-line limit of ${MAX_QTY_PER_LINE}`);
  return qty;
}

export class Cart {
  #catalog;
  #items = new Map(); // sku -> qty, in insertion order
  #codes = [];

  constructor(catalog) {
    if (!catalog) throw new CartError('a cart needs a catalog');
    this.#catalog = catalog;
  }

  add(sku, qty = 1) {
    checkQty(qty);
    let product;
    try {
      product = this.#catalog.sellable(sku);
    } catch (e) {
      if (e instanceof CatalogError) throw new CartError(e.message);
      throw e;
    }
    const next = (this.#items.get(product.sku) ?? 0) + qty;
    checkQty(next);
    if (next === 0) this.#items.delete(product.sku);
    else this.#items.set(product.sku, next);
    return this;
  }

  setQty(sku, qty) {
    checkQty(qty);
    const key = String(sku).toUpperCase();
    if (!this.#items.has(key)) {
      if (qty === 0) return this;
      return this.add(key, qty);
    }
    if (qty === 0) this.#items.delete(key);
    else this.#items.set(key, qty);
    return this;
  }

  remove(sku) {
    this.#items.delete(String(sku).toUpperCase());
    return this;
  }

  clear() {
    this.#items.clear();
    this.#codes = [];
    return this;
  }

  /** Coupon codes typed in by the customer, kept as entered (trimmed); duplicates ignored case-insensitively. */
  addCode(code) {
    const trimmed = String(code ?? '').trim();
    if (!trimmed) throw new CartError('coupon code must not be empty');
    if (!this.#codes.some((c) => c.toUpperCase() === trimmed.toUpperCase())) this.#codes.push(trimmed);
    return this;
  }

  get codes() {
    return [...this.#codes];
  }

  get isEmpty() {
    return this.#items.size === 0;
  }

  get itemCount() {
    let n = 0;
    for (const qty of this.#items.values()) n += qty;
    return n;
  }

  /**
   * Priced lines in the order items were first added:
   * [{ sku, name, category, taxClass, qty, unitCents }]
   */
  lines() {
    const out = [];
    for (const [sku, qty] of this.#items) {
      const p = this.#catalog.get(sku);
      out.push({ sku, name: p.name, category: p.category, taxClass: p.taxClass, qty, unitCents: p.priceCents });
    }
    return out;
  }

  toJSON() {
    return { items: Object.fromEntries(this.#items), codes: this.codes };
  }

  static fromJSON(catalog, data) {
    const cart = new Cart(catalog);
    for (const [sku, qty] of Object.entries(data?.items ?? {})) cart.add(sku, qty);
    for (const code of data?.codes ?? []) cart.addCode(code);
    return cart;
  }
}
