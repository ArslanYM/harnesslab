// Turns requested items into priced order lines, applying volume tiers.

export class PricingError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PricingError';
  }
}

/**
 * Unit price for buying `qty` units of `product`.
 * The applicable tier is the one with the largest minQty the quantity reaches;
 * below the first tier the base price applies.
 */
export function unitPriceFor(product, qty) {
  if (!Number.isInteger(qty) || qty < 1) throw new PricingError(`quantity must be a positive integer, got ${qty}`);
  let unit = product.priceCents;
  for (const tier of product.tiers) {
    if (qty >= tier.minQty) unit = tier.unitCents;
    else break;
  }
  return unit;
}

/**
 * Merge requested items so each SKU appears once, keeping first-seen order.
 * items: [{ sku, qty }]
 */
export function mergeItems(items) {
  if (!Array.isArray(items) || items.length === 0) throw new PricingError('an order needs at least one item');
  const merged = new Map();
  for (const item of items) {
    const sku = String(item?.sku ?? '').trim().toUpperCase();
    if (!sku) throw new PricingError('item without sku');
    if (!Number.isInteger(item.qty) || item.qty < 1) {
      throw new PricingError(`quantity for ${sku} must be a positive integer, got ${item.qty}`);
    }
    merged.set(sku, (merged.get(sku) ?? 0) + item.qty);
  }
  return [...merged].map(([sku, qty]) => ({ sku, qty }));
}

/**
 * Price items against the catalog.
 * Returns lines: [{ sku, name, taxClass, qty, unitCents, listUnitCents, subtotalCents }]
 * (listUnitCents is the base price, so receipts can show the volume saving).
 */
export function priceLines(catalog, items) {
  return mergeItems(items).map(({ sku, qty }) => {
    const product = catalog.get(sku);
    const unitCents = unitPriceFor(product, qty);
    return {
      sku: product.sku,
      name: product.name,
      taxClass: product.taxClass,
      qty,
      unitCents,
      listUnitCents: product.priceCents,
      subtotalCents: unitCents * qty,
    };
  });
}

/** Total saved through volume tiers across lines. */
export function volumeSavings(lines) {
  return lines.reduce((s, l) => s + (l.listUnitCents - l.unitCents) * l.qty, 0);
}
