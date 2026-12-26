// Sales report over a batch of orders built by buildOrder().
import { formatMoney } from './money.js';

/**
 * Aggregate orders per currency.
 * Returns { [currency]: { orders, grossCents, taxCents, revenueExTaxCents, discountCents, shippingCents } }
 *   grossCents         what customers paid in total
 *   taxCents           tax collected (owed to the tax office)
 *   revenueExTaxCents  goods + shipping, without tax
 */
export function salesReport(orders) {
  const out = {};
  for (const order of orders) {
    const bucket = (out[order.currency] ??= {
      orders: 0,
      grossCents: 0,
      taxCents: 0,
      revenueExTaxCents: 0,
      discountCents: 0,
      shippingCents: 0,
    });
    bucket.orders += 1;
    bucket.grossCents += order.totalCents;
    bucket.taxCents += order.taxCents;
    bucket.revenueExTaxCents += order.netCents + order.shippingCents;
    bucket.discountCents += order.discountCents;
    bucket.shippingCents += order.shippingCents;
  }
  return out;
}

/** Tax owed per region and rate: { [region]: { [rate]: cents } }. */
export function taxLiability(orders) {
  const out = {};
  for (const order of orders) {
    const bucket = (out[order.region] ??= {});
    for (const [rate, cents] of Object.entries(order.taxByRate)) {
      bucket[rate] = (bucket[rate] ?? 0) + cents;
    }
  }
  return out;
}

/** Human-readable report, one block per currency (sorted by currency code). */
export function renderReport(orders) {
  const report = salesReport(orders);
  const blocks = [];
  for (const currency of Object.keys(report).sort()) {
    const r = report[currency];
    const m = (c) => formatMoney(c, currency);
    blocks.push(
      [
        `${currency}: ${r.orders} order${r.orders === 1 ? '' : 's'}`,
        `  gross     ${m(r.grossCents)}`,
        `  tax       ${m(r.taxCents)}`,
        `  revenue   ${m(r.revenueExTaxCents)}`,
        `  discounts ${m(r.discountCents)}`,
      ].join('\n'),
    );
  }
  return blocks.join('\n\n');
}
