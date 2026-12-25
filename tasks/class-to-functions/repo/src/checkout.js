import { ShoppingCart } from './cart.js';
import { formatCents } from './money.js';

export function buildCart(lines, discountPercent = 0) {
  const cart = new ShoppingCart();
  for (const { sku, priceCents, qty } of lines) cart.addItem(sku, priceCents, qty);
  if (discountPercent) cart.applyDiscount(discountPercent);
  return cart;
}

export function summary(cart) {
  return `${cart.itemCount()} item(s), total ${formatCents(cart.total())}`;
}
