// Plain-text invoice for an order built by buildOrder().
import { formatMoney } from './money.js';

export const INVOICE_WIDTH = 42;

/** Left text and right-aligned amount on one line of INVOICE_WIDTH characters. */
export function row(left, right) {
  return left + ' '.repeat(Math.max(1, INVOICE_WIDTH - left.length - right.length)) + right;
}

const byRateAscending = (taxByRate) => Object.keys(taxByRate).sort((a, b) => Number(a) - Number(b));

function lineRows(order, money) {
  const out = [];
  for (const l of order.lines) {
    out.push(row(`${l.qty} x ${l.name}`, money(l.subtotalCents)));
    if (l.qty > 1) out.push(`    @ ${money(l.unitCents)} each`);
  }
  return out;
}

/**
 * Invoice layout:
 *
 *   INVOICE <region>
 *   <one row per line, plus an "@ price each" row when qty > 1>
 *   ----
 *   Subtotal
 *   Discount            (only when there is a discount, shown negative)
 *   Shipping            (only when shipping > 0)
 *   <taxLabel> <rate>%  (one row per rate in taxByRate, ascending rate)
 *   ====
 *   Total
 */
export function renderInvoice(order) {
  const money = (c) => formatMoney(c, order.currency);
  const out = [`INVOICE ${order.region}`];
  out.push(...lineRows(order, money));
  out.push('-'.repeat(INVOICE_WIDTH));
  out.push(row('Subtotal', money(order.subtotalCents)));
  if (order.discountCents > 0) out.push(row('Discount', money(-order.discountCents)));
  if (order.shippingCents > 0) out.push(row('Shipping', money(order.shippingCents)));
  const rates = byRateAscending(order.taxByRate);
  if (!order.pricesIncludeTax) {
    for (const rate of rates) out.push(row(`${order.taxLabel} ${rate}%`, money(order.taxByRate[rate])));
  }
  out.push('='.repeat(INVOICE_WIDTH));
  out.push(row('Total', money(order.totalCents)));
  if (order.pricesIncludeTax) {
    for (const rate of rates) out.push(row(`incl. ${order.taxLabel} ${rate}%`, money(order.taxByRate[rate])));
  }
  return out.join('\n');
}

/** One-line summary used in order lists and e-mails. */
export function summaryLine(order) {
  const count = order.lines.reduce((n, l) => n + l.qty, 0);
  const items = count === 1 ? '1 item' : `${count} items`;
  return `${items}, ${formatMoney(order.totalCents, order.currency)}`;
}
