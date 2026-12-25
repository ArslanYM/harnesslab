// Money formatting (unrelated to the customer model).
export function formatAmount(cents, currency = 'EUR') {
  const sign = cents < 0 ? '-' : '';
  return `${sign}${(Math.abs(cents) / 100).toFixed(2)} ${currency}`;
}
