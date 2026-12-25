// Static product catalog (used by the storefront pages, not by the cart).
const PRODUCTS = new Map([
  ['TEE-BLK', { name: 'Black tee', priceCents: 1999 }],
  ['MUG-01', { name: 'Coffee mug', priceCents: 1250 }],
  ['STK-PK', { name: 'Sticker pack', priceCents: 499 }],
]);

export function lookup(sku) {
  return PRODUCTS.get(sku) ?? null;
}

export function allSkus() {
  return [...PRODUCTS.keys()].sort();
}
