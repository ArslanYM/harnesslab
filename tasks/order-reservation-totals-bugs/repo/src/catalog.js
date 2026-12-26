// Product catalog with optional volume (quantity) price tiers.
import { assertCents } from './money.js';

export class CatalogError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CatalogError';
  }
}

const TAX_CLASSES = ['standard', 'reduced', 'exempt'];

/**
 * A product:
 *   { sku, name, priceCents, taxClass = 'standard', tiers = [] }
 * tiers: [{ minQty, unitCents }] — "from minQty units, each unit costs unitCents".
 * Tiers are stored sorted by minQty ascending; minQty must be >= 2 and unique,
 * and a tier's price may not be higher than the base price or the previous tier.
 */
function normalise(input) {
  const sku = String(input?.sku ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9-]{2,24}$/.test(sku)) throw new CatalogError(`invalid sku ${input?.sku}`);
  if (typeof input.name !== 'string' || !input.name.trim()) throw new CatalogError(`${sku}: name required`);
  assertCents(input.priceCents, `${sku} priceCents`);
  if (input.priceCents < 0) throw new CatalogError(`${sku}: negative price`);
  const taxClass = input.taxClass ?? 'standard';
  if (!TAX_CLASSES.includes(taxClass)) throw new CatalogError(`${sku}: unknown tax class ${taxClass}`);

  const tiers = [...(input.tiers ?? [])]
    .map((t) => ({ minQty: t.minQty, unitCents: t.unitCents }))
    .sort((a, b) => a.minQty - b.minQty);
  let previousPrice = input.priceCents;
  let previousQty = 1;
  for (const tier of tiers) {
    if (!Number.isInteger(tier.minQty) || tier.minQty < 2) {
      throw new CatalogError(`${sku}: tier minQty must be an integer >= 2`);
    }
    if (tier.minQty === previousQty) throw new CatalogError(`${sku}: duplicate tier for ${tier.minQty} units`);
    assertCents(tier.unitCents, `${sku} tier unitCents`);
    if (tier.unitCents > previousPrice) {
      throw new CatalogError(`${sku}: tier for ${tier.minQty} units is more expensive than the tier below`);
    }
    previousPrice = tier.unitCents;
    previousQty = tier.minQty;
  }

  return Object.freeze({
    sku,
    name: input.name.trim(),
    priceCents: input.priceCents,
    taxClass,
    tiers: Object.freeze(tiers.map((t) => Object.freeze(t))),
  });
}

export class Catalog {
  #bySku = new Map();

  constructor(products = []) {
    for (const p of products) this.add(p);
  }

  add(input) {
    const product = normalise(input);
    if (this.#bySku.has(product.sku)) throw new CatalogError(`duplicate sku ${product.sku}`);
    this.#bySku.set(product.sku, product);
    return product;
  }

  replace(input) {
    const product = normalise(input);
    if (!this.#bySku.has(product.sku)) throw new CatalogError(`unknown sku ${product.sku}`);
    this.#bySku.set(product.sku, product);
    return product;
  }

  get(sku) {
    const product = this.#bySku.get(String(sku).trim().toUpperCase());
    if (!product) throw new CatalogError(`unknown sku ${sku}`);
    return product;
  }

  has(sku) {
    return this.#bySku.has(String(sku).trim().toUpperCase());
  }

  all() {
    return [...this.#bySku.values()];
  }
}
