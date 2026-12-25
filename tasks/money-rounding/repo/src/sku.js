// SKU validation for catalogue imports (unrelated to totals).
export function isValidSku(sku) {
  return /^[A-Z]{3}-\d{4}$/.test(sku);
}
