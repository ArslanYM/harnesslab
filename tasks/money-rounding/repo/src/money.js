// Money helpers. Amounts are passed around as integer cents.

export function toDollars(cents) {
  return cents / 100;
}

export function toCents(dollars) {
  return Math.trunc(dollars * 100);
}

export function percentOf(cents, percent) {
  return Math.round((cents * percent) / 100);
}

export function formatCents(cents) {
  return '$' + toDollars(cents).toFixed(2);
}
