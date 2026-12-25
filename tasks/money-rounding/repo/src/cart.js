import { toDollars, toCents, percentOf, formatCents } from './money.js';

export function cartTotal(items, discountPercent = 0) {
  let subtotal = 0;
  for (const item of items) {
    subtotal += toDollars(item.priceCents) * item.qty;
  }
  const subtotalCents = toCents(subtotal);
  const discountCents = toCents(toDollars(percentOf(subtotalCents, discountPercent)));
  const totalCents = toCents(subtotal - toDollars(discountCents));
  return { subtotalCents, discountCents, totalCents };
}

export function receiptLine(items, discountPercent = 0) {
  const t = cartTotal(items, discountPercent);
  return `Subtotal ${formatCents(t.subtotalCents)} · Discount ${formatCents(t.discountCents)} · Total ${formatCents(t.totalCents)}`;
}
