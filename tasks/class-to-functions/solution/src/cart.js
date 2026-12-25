// Shopping cart used by the checkout flow.
// Thin mutable wrapper around the pure functions in cart-core.js.
import * as core from './cart-core.js';

export class ShoppingCart {
  constructor(initial = core.createCart()) {
    this.state = initial;
  }

  addItem(sku, priceCents, qty = 1) {
    this.state = core.addItem(this.state, sku, priceCents, qty);
    return this;
  }

  removeItem(sku) {
    this.state = core.removeItem(this.state, sku);
    return this;
  }

  setQuantity(sku, qty) {
    this.state = core.setQuantity(this.state, sku, qty);
    return this;
  }

  applyDiscount(percent) {
    this.state = core.applyDiscount(this.state, percent);
    return this;
  }

  subtotal() {
    return core.cartSubtotal(this.state);
  }

  total() {
    return core.cartTotal(this.state);
  }

  itemCount() {
    return core.itemCount(this.state);
  }
}
