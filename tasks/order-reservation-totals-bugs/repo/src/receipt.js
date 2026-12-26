// Text receipt for an order or quote produced by OrderService.
import { formatMoney } from './money.js';

function pad(left, right, width = 44) {
  return left + ' '.repeat(Math.max(1, width - left.length - right.length)) + right;
}

export function renderReceipt(order, currency = 'USD') {
  const m = (c) => formatMoney(c, currency);
  const out = [];
  if (order.id) out.push(`Order ${order.id} (${order.status})`);
  for (const l of order.lines) {
    out.push(pad(`${l.qty} x ${l.name} @ ${m(l.unitCents)}`, m(l.subtotalCents)));
    if (l.unitCents < l.listUnitCents) out.push(`    volume price, list ${m(l.listUnitCents)}`);
  }
  out.push(pad('Subtotal', m(order.subtotalCents)));
  if (order.discountCents > 0) out.push(pad('Discount', `-${m(order.discountCents)}`));
  out.push(pad('Tax', m(order.taxCents)));
  out.push(pad('Total', m(order.totalCents)));
  if (order.volumeSavingsCents > 0) out.push(`You saved ${m(order.volumeSavingsCents)} with volume pricing.`);
  return out.join('\n');
}
