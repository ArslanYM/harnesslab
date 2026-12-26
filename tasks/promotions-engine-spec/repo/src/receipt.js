// Plain-text receipt for an order produced by checkout().
import { formatCents } from './money.js';

const WIDTH = 40;

function row(left, right) {
  const gap = Math.max(1, WIDTH - left.length - right.length);
  return left + ' '.repeat(gap) + right;
}

function truncate(text, max) {
  return text.length <= max ? text : text.slice(0, max - 1) + '…';
}

export function renderReceipt(order) {
  const money = (c) => formatCents(c, order.currency);
  const out = [];
  out.push('='.repeat(WIDTH));
  for (const line of order.lines) {
    const label = `${line.qty} x ${truncate(line.name, 22)}`;
    out.push(row(label, money(line.subtotalCents)));
    if (line.discountCents > 0) out.push(row('    discount', '-' + money(line.discountCents)));
  }
  out.push('-'.repeat(WIDTH));
  out.push(row('Subtotal', money(order.subtotalCents)));
  for (const p of order.promotions) {
    out.push(row(`  ${truncate(p.label, 26)}`, '-' + money(p.discountCents)));
  }
  if (order.shippingCents > 0) out.push(row('Shipping', money(order.shippingCents)));
  const rates = Object.keys(order.taxByRate).sort((a, b) => Number(a) - Number(b));
  for (const rate of rates) out.push(row(`Tax ${rate}%`, money(order.taxByRate[rate])));
  out.push(row('TOTAL', money(order.totalCents)));
  out.push('='.repeat(WIDTH));
  for (const w of order.warnings) out.push(`! ${w}`);
  return out.join('\n');
}
