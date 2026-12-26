// Checkout: cart -> promotions -> tax -> order totals.
import { applyPromotions, validatePromotion, PromotionError } from './promotions.js';
import { computeTax, getRegion } from './tax.js';
import { sumCents } from './money.js';

export class CheckoutError extends Error {
  constructor(message, cause) {
    super(message);
    this.name = 'CheckoutError';
    if (cause) this.cause = cause;
  }
}

/**
 * Load promotion definitions (e.g. from a JSON admin file), validating each one.
 * Invalid definitions are reported, not thrown, so one bad promo cannot take the shop down.
 */
export function loadPromotions(definitions) {
  const valid = [];
  const errors = [];
  for (const def of definitions) {
    try {
      valid.push(validatePromotion(def));
    } catch (e) {
      if (!(e instanceof PromotionError)) throw e;
      errors.push({ id: e.promotionId ?? null, code: e.code, message: e.message });
    }
  }
  return { promotions: valid, errors };
}

/**
 * Price a cart.
 * options: { region, now, promotions = [], shippingCents = 0 }
 * Returns a plain order object that receipt.js knows how to render.
 */
export function checkout(cart, options) {
  const { region, now, promotions = [], shippingCents = 0 } = options ?? {};
  if (cart.isEmpty) throw new CheckoutError('cannot check out an empty cart');
  if (!Number.isFinite(now)) throw new CheckoutError('checkout needs a numeric `now` timestamp');
  const regionInfo = getRegion(region);

  let promo;
  try {
    promo = applyPromotions(cart.lines(), promotions, { now, couponCodes: cart.codes });
  } catch (e) {
    if (e instanceof PromotionError) throw new CheckoutError(`promotion problem: ${e.message}`, e);
    throw e;
  }

  const taxed = computeTax(promo.lines, region);
  const lines = taxed.lines.map((l) => ({
    sku: l.sku,
    name: l.name,
    qty: l.qty,
    unitCents: l.unitCents,
    subtotalCents: l.subtotalCents,
    discountCents: l.discountCents,
    netCents: l.netCents,
    taxCents: l.taxCents,
  }));

  const subtotalCents = sumCents(lines.map((l) => l.subtotalCents));
  const discountCents = sumCents(lines.map((l) => l.discountCents));
  const netCents = sumCents(lines.map((l) => l.netCents));
  if (subtotalCents - discountCents !== netCents) {
    throw new CheckoutError('internal error: line amounts do not add up');
  }

  return {
    region,
    currency: regionInfo.currency,
    lines,
    promotions: promo.applied.map((a) => ({ ...a })),
    warnings: promo.unmatchedCodes.map((code) => `coupon ${code} is not valid`),
    subtotalCents,
    discountCents,
    netCents,
    taxCents: taxed.taxCents,
    taxByRate: taxed.byRate,
    shippingCents,
    totalCents: netCents + taxed.taxCents + shippingCents,
  };
}
