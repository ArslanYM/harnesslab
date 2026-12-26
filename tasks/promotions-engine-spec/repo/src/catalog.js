// Product catalog: the source of truth for prices, categories and tax classes.
import { assertCents } from './money.js';

export class CatalogError extends Error {
  constructor(message, sku) {
    super(message);
    this.name = 'CatalogError';
    this.sku = sku;
  }
}

const SKU_RE = /^[A-Z0-9][A-Z0-9-]{1,31}$/;
const TAX_CLASSES = new Set(['standard', 'reduced', 'zero']);

function normaliseProduct(input) {
  if (!input || typeof input !== 'object') throw new CatalogError('product must be an object');
  const sku = String(input.sku ?? '').trim().toUpperCase();
  if (!SKU_RE.test(sku)) throw new CatalogError(`invalid sku "${input.sku}"`, input.sku);
  if (typeof input.name !== 'string' || !input.name.trim()) {
    throw new CatalogError(`product ${sku} needs a name`, sku);
  }
  try {
    assertCents(input.priceCents, 'priceCents');
  } catch (e) {
    throw new CatalogError(`product ${sku}: ${e.message}`, sku);
  }
  if (input.priceCents < 0) throw new CatalogError(`product ${sku} has a negative price`, sku);
  const category = String(input.category ?? 'general').trim().toLowerCase();
  const taxClass = input.taxClass ?? 'standard';
  if (!TAX_CLASSES.has(taxClass)) throw new CatalogError(`product ${sku} has unknown tax class ${taxClass}`, sku);
  return Object.freeze({
    sku,
    name: input.name.trim(),
    priceCents: input.priceCents,
    category,
    taxClass,
    active: input.active !== false,
  });
}

export class Catalog {
  #products = new Map();

  constructor(products = []) {
    for (const p of products) this.add(p);
  }

  add(input) {
    const product = normaliseProduct(input);
    if (this.#products.has(product.sku)) {
      throw new CatalogError(`duplicate sku ${product.sku}`, product.sku);
    }
    this.#products.set(product.sku, product);
    return product;
  }

  update(sku, changes) {
    const current = this.get(sku);
    const next = normaliseProduct({ ...current, ...changes, sku: current.sku });
    this.#products.set(next.sku, next);
    return next;
  }

  has(sku) {
    return this.#products.has(String(sku).toUpperCase());
  }

  get(sku) {
    const product = this.#products.get(String(sku).toUpperCase());
    if (!product) throw new CatalogError(`unknown sku ${sku}`, sku);
    return product;
  }

  /** Like get(), but also refuses products that have been deactivated. */
  sellable(sku) {
    const product = this.get(sku);
    if (!product.active) throw new CatalogError(`product ${product.sku} is not for sale`, product.sku);
    return product;
  }

  inCategory(category) {
    const wanted = String(category).toLowerCase();
    return [...this.#products.values()].filter((p) => p.category === wanted);
  }

  list() {
    return [...this.#products.values()].sort((a, b) => a.sku.localeCompare(b.sku));
  }

  get size() {
    return this.#products.size;
  }
}
