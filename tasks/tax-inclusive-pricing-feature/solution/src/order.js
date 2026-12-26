// Builds a priced order (lines, discount, shipping, tax, totals) and computes refunds.
import { allocate, assertCents, percentOf, roundHalfUp, sum } from './money.js';
import { getRegion } from './regions.js';
import { extractTax, shippingTax, taxByRate, taxLines, taxOn } from './tax.js';

export class OrderError extends Error {
  constructor(message) {
    super(message);
    this.name = 'OrderError';
  }
}

function resolveRegion(region) {
  return typeof region === 'string' ? getRegion(region) : region;
}

/** Merge duplicate SKUs (first-seen order) and validate quantities. */
export function normaliseItems(items) {
  if (!Array.isArray(items) || items.length === 0) throw new OrderError('order needs at least one item');
  const merged = new Map();
  for (const item of items) {
    const sku = String(item?.sku ?? '').trim().toUpperCase();
    if (!sku) throw new OrderError('item without sku');
    if (!Number.isInteger(item.qty) || item.qty < 1) throw new OrderError(`bad quantity for ${sku}: ${item.qty}`);
    merged.set(sku, (merged.get(sku) ?? 0) + item.qty);
  }
  return [...merged].map(([sku, qty]) => ({ sku, qty }));
}

/**
 * Order-level discount amount.
 * discount: undefined | { percent } | { amountCents }  (amount is capped at the subtotal)
 */
export function discountFor(discount, subtotalCents) {
  if (discount === undefined || discount === null) return 0;
  if ('percent' in discount) {
    if (!(typeof discount.percent === 'number' && discount.percent > 0 && discount.percent <= 100)) {
      throw new OrderError('discount percent must be in (0, 100]');
    }
    return percentOf(subtotalCents, discount.percent);
  }
  if ('amountCents' in discount) {
    assertCents(discount.amountCents, 'discount amountCents');
    if (discount.amountCents <= 0) throw new OrderError('discount amount must be positive');
    return Math.min(discount.amountCents, subtotalCents);
  }
  throw new OrderError('discount must have percent or amountCents');
}

/** Shipping charge after the region's free-shipping threshold (compared with the goods total after discount). */
export function shippingFor(requestedCents, netCents, region) {
  assertCents(requestedCents, 'shippingCents');
  if (requestedCents < 0) throw new OrderError('shipping cannot be negative');
  if (region.freeShippingOverCents !== null && netCents >= region.freeShippingOverCents) return 0;
  return requestedCents;
}

/**
 * Build a priced order.
 *
 * request: { items: [{ sku, qty }], discount?, shippingCents = 0 }
 * context: { catalog, region }  (region: code string or a region object from regions.js)
 *
 * Result:
 * {
 *   region, currency, taxLabel,
 *   lines: [{ sku, name, taxClass, qty, unitCents, subtotalCents, discountCents, netCents, taxRate, taxCents }],
 *   subtotalCents, discountCents, netCents,
 *   shippingCents, shippingTaxCents,
 *   taxCents,          // line taxes + shipping tax
 *   taxByRate,         // { [rate]: cents }, lines and shipping together, zero entries omitted
 *   totalCents,
 * }
 */
export function buildOrder(request, { catalog, region: regionInput }) {
  const region = resolveRegion(regionInput);
  const items = normaliseItems(request?.items);

  const priced = items.map(({ sku, qty }) => {
    const p = catalog.get(sku);
    return { sku: p.sku, name: p.name, taxClass: p.taxClass, qty, unitCents: p.priceCents, subtotalCents: p.priceCents * qty };
  });
  const subtotalCents = sum(priced.map((l) => l.subtotalCents));

  const discountCents = discountFor(request.discount, subtotalCents);
  const shares = discountCents === 0 ? priced.map(() => 0) : allocate(discountCents, priced.map((l) => l.subtotalCents));
  const discounted = priced.map((l, i) => ({ ...l, discountCents: shares[i], netCents: l.subtotalCents - shares[i] }));
  const netCents = subtotalCents - discountCents;

  const inclusive = region.pricesIncludeTax;
  const lines = taxLines(discounted, region).map((l) => ({
    ...l,
    exTaxCents: inclusive ? l.netCents - l.taxCents : l.netCents,
  }));
  const shippingCents = shippingFor(request.shippingCents ?? 0, netCents, region);
  const ship = shippingTax(shippingCents, region);

  const lineTax = sum(lines.map((l) => l.taxCents));
  const taxCents = lineTax + ship.taxCents;

  const totalCents = inclusive ? netCents + shippingCents : netCents + shippingCents + taxCents;

  return {
    region: region.code,
    currency: region.currency,
    taxLabel: region.taxLabel,
    pricesIncludeTax: inclusive,
    lines,
    subtotalCents,
    discountCents,
    netCents,
    shippingCents,
    shippingTaxCents: ship.taxCents,
    taxCents,
    taxByRate: taxByRate([...lines, ship]),
    totalCents,
    exTaxCents: totalCents - taxCents,
  };
}

/**
 * Refund for returning `qty` units of `sku` from an order (shipping is never refunded).
 * Returning the whole line refunds exactly what was paid for it; a partial return refunds
 * the proportional share of the line's net amount (rounded half-up) plus tax on that share.
 * Returns { sku, qty, netCents, taxCents, totalCents }.
 */
export function refundFor(order, sku, qty) {
  const key = String(sku).trim().toUpperCase();
  const line = order.lines.find((l) => l.sku === key);
  if (!line) throw new OrderError(`order has no line for ${sku}`);
  if (!Number.isInteger(qty) || qty < 1 || qty > line.qty) {
    throw new OrderError(`can only refund between 1 and ${line.qty} units of ${key}`);
  }
  const inclusive = order.pricesIncludeTax === true;
  const total = (net, tax) => (inclusive ? net : net + tax);
  if (qty === line.qty) {
    return { sku: key, qty, netCents: line.netCents, taxCents: line.taxCents, totalCents: total(line.netCents, line.taxCents) };
  }
  const netCents = roundHalfUp((line.netCents * qty) / line.qty);
  const taxCents = inclusive ? extractTax(netCents, line.taxRate) : taxOn(netCents, line.taxRate);
  return { sku: key, qty, netCents, taxCents, totalCents: total(netCents, taxCents) };
}
