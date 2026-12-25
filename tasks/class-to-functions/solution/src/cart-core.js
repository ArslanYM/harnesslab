// Pure functions over plain cart objects: { items: [{ sku, priceCents, qty }], discountPercent }.
// All prices are integer cents. Update functions never mutate their input.

export function createCart() {
  return { items: [], discountPercent: 0 };
}

// If the SKU is already in the cart, its quantity is increased and the
// ORIGINAL price is kept (the new price is ignored).
export function addItem(cart, sku, priceCents, qty = 1) {
  if (!Number.isInteger(qty) || qty <= 0) {
    throw new RangeError('Quantity must be a positive integer');
  }
  const exists = cart.items.some(i => i.sku === sku);
  const items = exists
    ? cart.items.map(i => (i.sku === sku ? { ...i, qty: i.qty + qty } : i))
    : [...cart.items, { sku, priceCents, qty }];
  return { ...cart, items };
}

// Removing a SKU that is not in the cart is a no-op.
export function removeItem(cart, sku) {
  return { ...cart, items: cart.items.filter(i => i.sku !== sku) };
}

// Setting the quantity to 0 removes the line.
export function setQuantity(cart, sku, qty) {
  if (!Number.isInteger(qty) || qty < 0) {
    throw new RangeError('Quantity must be a non-negative integer');
  }
  if (!cart.items.some(i => i.sku === sku)) {
    throw new Error(`Unknown SKU: ${sku}`);
  }
  if (qty === 0) return removeItem(cart, sku);
  return { ...cart, items: cart.items.map(i => (i.sku === sku ? { ...i, qty } : i)) };
}

export function applyDiscount(cart, percent) {
  if (typeof percent !== 'number' || percent < 0 || percent > 100) {
    throw new RangeError('Discount must be between 0 and 100');
  }
  return { ...cart, items: [...cart.items], discountPercent: percent };
}

export function cartSubtotal(cart) {
  return cart.items.reduce((sum, i) => sum + i.priceCents * i.qty, 0);
}

// Discount is applied to the subtotal, then rounded to the nearest cent.
export function cartTotal(cart) {
  return Math.round((cartSubtotal(cart) * (100 - cart.discountPercent)) / 100);
}

export function itemCount(cart) {
  return cart.items.reduce((sum, i) => sum + i.qty, 0);
}
