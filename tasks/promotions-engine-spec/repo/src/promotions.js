// Promotion engine: validates promotion definitions and applies them to priced cart lines.
// TODO: implement according to the promotions spec. checkout.js already depends on these exports.

export class PromotionError extends Error {}

export function validatePromotion(promo) {
  throw new Error('not implemented');
}

export function isActive(promo, now, couponCodes = []) {
  throw new Error('not implemented');
}

export function applyPromotions(lines, promotions, options = {}) {
  throw new Error('not implemented');
}
