// Integer-cent money helpers. Every amount in this codebase is an integer number of cents.

const SYMBOLS = { USD: '$', EUR: '€', GBP: '£' };

export function assertCents(value, name = 'amount') {
  if (!Number.isInteger(value)) {
    throw new TypeError(`${name} must be an integer number of cents, got ${value}`);
  }
  return value;
}

/** Parse a decimal string such as "12.5" or "-3.07" into cents. */
export function toCents(text) {
  const m = /^(-)?(\d+)(?:\.(\d{1,2}))?$/.exec(String(text).trim());
  if (!m) throw new TypeError(`not a money amount: ${text}`);
  const cents = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0'));
  return m[1] ? -cents : cents;
}

/** Format cents for display: formatCents(123456, 'USD') -> "$1,234.56". */
export function formatCents(cents, currency = 'USD') {
  assertCents(cents);
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const frac = String(abs % 100).padStart(2, '0');
  const symbol = SYMBOLS[currency] ?? `${currency} `;
  return `${sign}${symbol}${whole}.${frac}`;
}

/**
 * `percent` percent of a non-negative amount of cents, rounded half-up to a whole cent.
 * percentOf(1005, 10) -> 101 (100.5 rounds up), percentOf(999, 15) -> 150.
 */
export function percentOf(cents, percent) {
  assertCents(cents);
  if (cents < 0) throw new RangeError('percentOf expects a non-negative amount');
  return Math.floor((cents * percent) / 100 + 0.5);
}

/**
 * Split `totalCents` into integer parts proportional to `weights` (largest-remainder method).
 * The parts always add up to exactly `totalCents`. Ties in the remainder go to the earlier index.
 * If every weight is 0, an array of zeros is returned when totalCents is 0; otherwise a RangeError
 * is thrown because there is nothing to allocate over.
 *
 * allocate(100, [1, 1, 1]) -> [34, 33, 33]
 * allocate(1000, [600, 300, 100]) -> [600, 300, 100]
 */
export function allocate(totalCents, weights) {
  assertCents(totalCents, 'totalCents');
  const weightSum = weights.reduce((s, w) => s + w, 0);
  if (weightSum === 0) {
    if (totalCents === 0) return weights.map(() => 0);
    throw new RangeError('cannot allocate a non-zero amount over zero weights');
  }
  const raw = weights.map((w) => (totalCents * w) / weightSum);
  const parts = raw.map((r) => Math.floor(r));
  let left = totalCents - parts.reduce((s, p) => s + p, 0);
  const order = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) {
    parts[order[k].i] += 1;
  }
  return parts;
}

export function sumCents(values) {
  return values.reduce((s, v) => s + assertCents(v), 0);
}
