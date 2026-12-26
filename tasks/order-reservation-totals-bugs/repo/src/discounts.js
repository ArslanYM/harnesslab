// Order-level discount codes, spread over the order lines.
import { allocate, percentOf } from './money.js';

export class DiscountError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'DiscountError';
    this.code = code;
  }
}

/**
 * A discount definition is one of:
 *   { type: 'percent', percent: 10 }                         10% off the order
 *   { type: 'amount', amountCents: 500, minSubtotalCents }   $5 off orders of at least minSubtotalCents
 */
export function validateDiscount(def) {
  if (def?.type === 'percent') {
    if (!(def.percent > 0 && def.percent <= 100)) throw new DiscountError('percent must be in (0, 100]', 'BAD_DISCOUNT');
  } else if (def?.type === 'amount') {
    if (!Number.isInteger(def.amountCents) || def.amountCents <= 0) {
      throw new DiscountError('amountCents must be a positive integer', 'BAD_DISCOUNT');
    }
  } else {
    throw new DiscountError(`unknown discount type ${def?.type}`, 'BAD_DISCOUNT');
  }
  return def;
}

export function lookupDiscount(codes, code) {
  if (code === undefined || code === null || code === '') return null;
  const key = String(code).trim().toUpperCase();
  const def = codes[key];
  if (!def) throw new DiscountError(`unknown discount code ${code}`, 'UNKNOWN_CODE');
  return validateDiscount(def);
}

/** The order-level discount amount for a given subtotal. */
export function discountAmount(def, subtotalCents) {
  if (!def) return 0;
  if (def.type === 'percent') return percentOf(subtotalCents, def.percent);
  if (subtotalCents < (def.minSubtotalCents ?? 0)) {
    throw new DiscountError(`order must be at least ${def.minSubtotalCents} cents for this code`, 'MIN_NOT_MET');
  }
  return Math.min(def.amountCents, subtotalCents);
}

/**
 * Apply an order discount: the amount is allocated over the lines in proportion
 * to their subtotals. Returns NEW line objects with discountCents and netCents set.
 */
export function applyOrderDiscount(lines, def) {
  const subtotal = lines.reduce((s, l) => s + l.subtotalCents, 0);
  const amount = discountAmount(def, subtotal);
  const shares = amount === 0 ? lines.map(() => 0) : allocate(amount, lines.map((l) => l.subtotalCents));
  return lines.map((line, i) => ({
    ...line,
    discountCents: shares[i],
    netCents: line.subtotalCents - shares[i],
  }));
}
