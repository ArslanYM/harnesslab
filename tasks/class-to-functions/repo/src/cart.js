// Shopping cart used by the checkout flow.
// All prices are integer cents.

export class ShoppingCart {
  constructor() {
    this.items = [];
    this.discountPercent = 0;
  }

  // Adds qty units of a SKU. If the SKU is already in the cart, its quantity
  // is increased and the ORIGINAL price is kept (the new price is ignored).
  addItem(sku, priceCents, qty = 1) {
    if (!Number.isInteger(qty) || qty <= 0) {
      throw new RangeError('Quantity must be a positive integer');
    }
    const existing = this.items.find(i => i.sku === sku);
    if (existing) {
      existing.qty += qty;
    } else {
      this.items.push({ sku, priceCents, qty });
    }
    return this;
  }

  // Removing a SKU that is not in the cart is a no-op.
  removeItem(sku) {
    this.items = this.items.filter(i => i.sku !== sku);
    return this;
  }

  // Setting the quantity to 0 removes the line.
  setQuantity(sku, qty) {
    if (!Number.isInteger(qty) || qty < 0) {
      throw new RangeError('Quantity must be a non-negative integer');
    }
    const existing = this.items.find(i => i.sku === sku);
    if (!existing) {
      throw new Error(`Unknown SKU: ${sku}`);
    }
    if (qty === 0) {
      return this.removeItem(sku);
    }
    existing.qty = qty;
    return this;
  }

  applyDiscount(percent) {
    if (typeof percent !== 'number' || percent < 0 || percent > 100) {
      throw new RangeError('Discount must be between 0 and 100');
    }
    this.discountPercent = percent;
    return this;
  }

  subtotal() {
    return this.items.reduce((sum, i) => sum + i.priceCents * i.qty, 0);
  }

  // Discount is applied to the subtotal, then rounded to the nearest cent.
  total() {
    return Math.round((this.subtotal() * (100 - this.discountPercent)) / 100);
  }

  itemCount() {
    return this.items.reduce((sum, i) => sum + i.qty, 0);
  }
}
