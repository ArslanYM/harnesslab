// Money is always represented as an integer number of cents. Floating point never
// touches a balance: decimal strings are parsed digit by digit.
import { ValidationError } from './errors.js';

const DECIMAL_RE = /^(-)?(\d+)(?:\.(\d{1,2}))?$/;

/**
 * Parse an amount into integer cents.
 *  - numbers are taken to already be cents and must be safe integers (1250 -> 1250)
 *  - strings are decimal currency amounts with at most two fraction digits
 *    ("12.5" -> 1250, "12.05" -> 1205, "-3" -> -300)
 */
export function parseAmount(input, field = 'amount') {
  if (typeof input === 'number') {
    if (!Number.isSafeInteger(input)) {
      throw new ValidationError(`${field} must be an integer number of cents`, field);
    }
    return input;
  }
  if (typeof input !== 'string') {
    throw new ValidationError(`${field} must be a number of cents or a decimal string`, field);
  }
  const match = DECIMAL_RE.exec(input.trim());
  if (!match) {
    throw new ValidationError(`${field} is not a valid amount: ${JSON.stringify(input)}`, field);
  }
  const [, sign, whole, fraction = ''] = match;
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents)) {
    throw new ValidationError(`${field} is too large`, field);
  }
  return sign ? -cents : cents;
}

/** Parse an amount that must be strictly positive (deposits, withdrawals, transfers). */
export function positiveCents(input, field = 'amount') {
  const cents = parseAmount(input, field);
  if (cents <= 0) {
    throw new ValidationError(`${field} must be positive`, field);
  }
  return cents;
}

/**
 * Format integer cents as a decimal string: 123456 -> "1234.56", -5 -> "-0.05".
 * With { grouping: true } thousands are separated by commas: "1,234.56".
 */
export function formatCents(cents, { grouping = false, sign = false } = {}) {
  if (!Number.isSafeInteger(cents)) {
    throw new ValidationError('cents must be a safe integer', 'cents');
  }
  const negative = cents < 0;
  const abs = Math.abs(cents);
  let whole = String(Math.floor(abs / 100));
  const fraction = String(abs % 100).padStart(2, '0');
  if (grouping) {
    whole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  const prefix = negative ? '-' : sign && cents > 0 ? '+' : '';
  return `${prefix}${whole}.${fraction}`;
}

/** Sum a list of cent amounts, refusing anything that is not a safe integer. */
export function sumCents(values) {
  let total = 0;
  for (const value of values) {
    if (!Number.isSafeInteger(value)) {
      throw new ValidationError(`cannot sum non-integer amount ${value}`, 'cents');
    }
    total += value;
  }
  if (!Number.isSafeInteger(total)) {
    throw new ValidationError('sum overflowed', 'cents');
  }
  return total;
}
