// Money helpers. Amounts are always integer cents.

export function assertCents(value, label = 'amount') {
  if (!Number.isInteger(value)) throw new TypeError(`${label} must be integer cents, got ${value}`);
  return value;
}

/** percent% of a non-negative cent amount, rounded half-up. */
export function percentOf(cents, percent) {
  assertCents(cents);
  if (cents < 0) throw new RangeError('percentOf expects a non-negative amount');
  return Math.floor((cents * percent) / 100 + 0.5);
}

/**
 * Split totalCents proportionally to weights using the largest-remainder method.
 * Parts always sum to totalCents; remainder ties go to the lower index.
 */
export function allocate(totalCents, weights) {
  assertCents(totalCents, 'totalCents');
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum === 0) {
    if (totalCents === 0) return weights.map(() => 0);
    throw new RangeError('cannot allocate over zero weights');
  }
  const exact = weights.map((w) => (totalCents * w) / sum);
  const parts = exact.map(Math.floor);
  let rest = totalCents - parts.reduce((a, b) => a + b, 0);
  const byFraction = exact
    .map((x, i) => [x - Math.floor(x), i])
    .sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; rest > 0; k++, rest--) parts[byFraction[k % byFraction.length][1]] += 1;
  return parts;
}

export function sum(values) {
  let total = 0;
  for (const v of values) total += assertCents(v);
  return total;
}

export function formatMoney(cents, currency = 'USD') {
  assertCents(cents);
  const symbol = { USD: '$', EUR: '€', GBP: '£' }[currency] ?? `${currency} `;
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${symbol}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}
