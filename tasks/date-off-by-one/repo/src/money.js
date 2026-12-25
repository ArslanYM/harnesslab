// Formatting for invoice amounts (not related to dates).
export function formatMoney(cents, currency = 'USD') {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${currency} ${(abs / 100).toFixed(2)}`;
}
