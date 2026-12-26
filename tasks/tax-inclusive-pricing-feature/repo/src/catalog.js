// Product catalog. Prices are stored exactly as they are shown to customers.
import { assertCents } from './money.js';
import { TAX_CLASSES } from './regions.js';

export class CatalogError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CatalogError';
  }
}

export class Catalog {
  #items = new Map();

  constructor(products = []) {
    for (const p of products) this.add(p);
  }

  add({ sku, name, priceCents, taxClass = 'standard' }) {
    const key = String(sku ?? '').trim().toUpperCase();
    if (!key) throw new CatalogError('sku required');
    if (this.#items.has(key)) throw new CatalogError(`duplicate sku ${key}`);
    if (typeof name !== 'string' || !name.trim()) throw new CatalogError(`${key}: name required`);
    assertCents(priceCents, `${key} price`);
    if (priceCents < 0) throw new CatalogError(`${key}: negative price`);
    if (!TAX_CLASSES.includes(taxClass)) throw new CatalogError(`${key}: unknown tax class ${taxClass}`);
    const product = Object.freeze({ sku: key, name: name.trim(), priceCents, taxClass });
    this.#items.set(key, product);
    return product;
  }

  get(sku) {
    const product = this.#items.get(String(sku).trim().toUpperCase());
    if (!product) throw new CatalogError(`unknown sku ${sku}`);
    return product;
  }

  list() {
    return [...this.#items.values()];
  }
}
