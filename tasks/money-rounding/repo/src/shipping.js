// Shipping options shown at checkout (not part of the cart total).
export const SHIPPING_OPTIONS = [
  { id: 'standard', label: 'Standard (5-7 days)', days: 7 },
  { id: 'express', label: 'Express (2 days)', days: 2 },
];

export function findShippingOption(id) {
  return SHIPPING_OPTIONS.find(o => o.id === id) ?? null;
}
