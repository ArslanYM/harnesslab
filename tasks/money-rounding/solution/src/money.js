// Money helpers. Amounts are passed around as integer cents.

export function toDollars(cents) {
  return cents / 100;
}

export function toCents(dollars) {
  return Math.round(dollars * 100);
}

// Integer percentage of an integer amount, rounded half away from zero.
export function percentOf(cents, percent) {
  const product = cents * percent;
  const sign = product < 0 ? -1 : 1;
  const abs = Math.abs(product);
  const whole = Math.floor(abs / 100);
  const remainder = abs % 100;
  return sign * (remainder >= 50 ? whole + 1 : whole) || 0;
}

export function formatCents(cents) {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100);
  const rest = String(abs % 100).padStart(2, '0');
  const grouped = String(dollars).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}$${grouped}.${rest}`;
}
