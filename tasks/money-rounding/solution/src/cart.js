import { percentOf, formatCents } from './money.js';

export function cartTotal(items, discountPercent = 0) {
  let subtotalCents = 0;
  for (const item of items) {
    subtotalCents += item.priceCents * item.qty;
  }
  const discountCents = percentOf(subtotalCents, discountPercent);
  const totalCents = subtotalCents - discountCents;
  return { subtotalCents, discountCents, totalCents };
}

export function receiptLine(items, discountPercent = 0) {
  const t = cartTotal(items, discountPercent);
  return `Subtotal ${formatCents(t.subtotalCents)} · Discount ${formatCents(t.discountCents)} · Total ${formatCents(t.totalCents)}`;
}
