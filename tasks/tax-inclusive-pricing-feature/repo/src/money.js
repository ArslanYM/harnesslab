// Money helpers. Amounts are integer cents everywhere.

const SYMBOLS = Object.freeze({ USD: '$', EUR: '€', GBP: '£' });
export const CURRENCIES = Object.freeze(Object.keys(SYMBOLS));

export function assertCents(value, label = 'amount') {
  if (!Number.isInteger(value)) throw new TypeError(`${label} must be integer cents, got ${value}`);
  return value;
}

/** Round a non-negative number half-up to an integer. */
export function roundHalfUp(x) {
  return Math.floor(x + 0.5);
}

/** percent% of a non-negative amount, rounded half-up to a whole cent. */
export function percentOf(cents, percent) {
  assertCents(cents);
  if (cents < 0) throw new RangeError('percentOf expects a non-negative amount');
  return roundHalfUp((cents * percent) / 100);
}

/** Largest-remainder split of totalCents in proportion to weights (ties to the lower index). */
export function allocate(totalCents, weights) {
  assertCents(totalCents, 'totalCents');
  const total = weights.reduce((a, b) => a + b, 0);
  if (total === 0) {
    if (totalCents === 0) return weights.map(() => 0);
    throw new RangeError('cannot allocate over zero weights');
  }
  const exact = weights.map((w) => (totalCents * w) / total);
  const parts = exact.map((x) => Math.floor(x));
  let rest = totalCents - parts.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => ({ i, f: x - Math.floor(x) })).sort((a, b) => b.f - a.f || a.i - b.i);
  for (let k = 0; rest > 0; k++, rest--) parts[order[k % order.length].i] += 1;
  return parts;
}

export function sum(values) {
  return values.reduce((a, v) => a + assertCents(v), 0);
}

/** formatMoney(123456, 'EUR') -> "€1,234.56"; negative amounts get a leading minus. */
export function formatMoney(cents, currency) {
  assertCents(cents);
  const symbol = SYMBOLS[currency];
  if (!symbol) throw new RangeError(`unsupported currency ${currency}`);
  const abs = Math.abs(cents);
  const whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${cents < 0 ? '-' : ''}${symbol}${whole}.${String(abs % 100).padStart(2, '0')}`;
}
