// Promotion engine: validates promotion definitions and applies them to priced cart lines.
import { allocate, percentOf } from './money.js';

export class PromotionError extends Error {
  constructor(message, code, promotionId = null) {
    super(message);
    this.name = 'PromotionError';
    this.code = code;
    this.promotionId = promotionId;
  }
}

const TYPES = new Set(['percent', 'fixed_order', 'buy_x_get_y']);
const DEFAULT_PRIORITY = 100;

const isPositiveInt = (v) => Number.isInteger(v) && v > 0;
const isNonNegativeInt = (v) => Number.isInteger(v) && v >= 0;
const isStringArray = (v) => Array.isArray(v) && v.every((s) => typeof s === 'string');

function checkTargets(promo, fail) {
  if (promo.skus !== undefined && !isStringArray(promo.skus)) fail('INVALID_TARGET', 'skus must be an array of strings');
  if (promo.categories !== undefined && !isStringArray(promo.categories)) {
    fail('INVALID_TARGET', 'categories must be an array of strings');
  }
}

export function validatePromotion(promo) {
  if (!promo || typeof promo !== 'object' || Array.isArray(promo) || typeof promo.id !== 'string' || !promo.id) {
    throw new PromotionError('promotion needs a non-empty string id', 'INVALID_ID', null);
  }
  const fail = (code, message) => {
    throw new PromotionError(`promotion ${promo.id}: ${message}`, code, promo.id);
  };
  if (!TYPES.has(promo.type)) fail('INVALID_TYPE', `unknown type ${promo.type}`);

  if (promo.type === 'percent') {
    const p = promo.percent;
    if (typeof p !== 'number' || !Number.isFinite(p) || p <= 0 || p > 100) {
      fail('INVALID_PERCENT', 'percent must be a number greater than 0 and at most 100');
    }
    checkTargets(promo, fail);
  } else if (promo.type === 'fixed_order') {
    if (!isPositiveInt(promo.amountCents)) fail('INVALID_AMOUNT', 'amountCents must be a positive integer');
    if (promo.minSubtotalCents !== undefined && !isNonNegativeInt(promo.minSubtotalCents)) {
      fail('INVALID_AMOUNT', 'minSubtotalCents must be a non-negative integer');
    }
    checkTargets(promo, fail);
  } else {
    if (typeof promo.sku !== 'string' || !promo.sku) fail('INVALID_TARGET', 'sku must be a non-empty string');
    if (!isPositiveInt(promo.buy) || !isPositiveInt(promo.get)) {
      fail('INVALID_QUANTITY', 'buy and get must be positive integers');
    }
  }

  for (const key of ['startsAt', 'endsAt']) {
    if (promo[key] !== undefined && (typeof promo[key] !== 'number' || !Number.isFinite(promo[key]))) {
      fail('INVALID_WINDOW', `${key} must be a finite number`);
    }
  }
  if (promo.startsAt !== undefined && promo.endsAt !== undefined && promo.endsAt <= promo.startsAt) {
    fail('INVALID_WINDOW', 'endsAt must be after startsAt');
  }
  if (promo.priority !== undefined && !Number.isInteger(promo.priority)) {
    fail('INVALID_PRIORITY', 'priority must be an integer');
  }
  if (promo.code !== undefined && (typeof promo.code !== 'string' || !promo.code.trim())) {
    fail('INVALID_CODE', 'code must be a non-empty string');
  }
  if (promo.exclusive !== undefined && typeof promo.exclusive !== 'boolean') {
    fail('INVALID_EXCLUSIVE', 'exclusive must be a boolean');
  }
  return promo;
}

const normCode = (c) => String(c).trim().toUpperCase();

function inWindow(promo, now) {
  if (promo.startsAt !== undefined && now < promo.startsAt) return false;
  if (promo.endsAt !== undefined && now >= promo.endsAt) return false;
  return true;
}

export function isActive(promo, now, couponCodes = []) {
  if (!inWindow(promo, now)) return false;
  if (promo.code === undefined) return true;
  const wanted = normCode(promo.code);
  return couponCodes.some((c) => normCode(c) === wanted);
}

function matchesTarget(promo, line) {
  if (promo.skus === undefined && promo.categories === undefined) return true;
  const sku = String(line.sku).toUpperCase();
  const category = String(line.category ?? '').toLowerCase();
  if (promo.skus?.some((s) => s.toUpperCase() === sku)) return true;
  if (promo.categories?.some((c) => c.toLowerCase() === category)) return true;
  return false;
}

/** Discount per line index for one promotion, given the current state. */
function discountsFor(promo, state) {
  const remaining = (s) => s.subtotalCents - s.discountCents;
  const out = state.map(() => 0);
  if (promo.type === 'percent') {
    state.forEach((s, i) => {
      if (matchesTarget(promo, s.line)) out[i] = percentOf(remaining(s), promo.percent);
    });
  } else if (promo.type === 'fixed_order') {
    const idx = state.map((s, i) => (matchesTarget(promo, s.line) ? i : -1)).filter((i) => i >= 0);
    const weights = idx.map((i) => remaining(state[i]));
    const eligible = weights.reduce((a, b) => a + b, 0);
    if (eligible > 0 && eligible >= (promo.minSubtotalCents ?? 0)) {
      const parts = allocate(Math.min(promo.amountCents, eligible), weights);
      idx.forEach((i, k) => {
        out[i] = parts[k];
      });
    }
  } else {
    const sku = promo.sku.toUpperCase();
    state.forEach((s, i) => {
      if (String(s.line.sku).toUpperCase() !== sku) return;
      const free = Math.floor(s.line.qty / (promo.buy + promo.get)) * promo.get;
      out[i] = Math.min(free * s.line.unitCents, remaining(s));
    });
  }
  return out;
}

function run(lines, promos) {
  const state = lines.map((line) => ({ line, subtotalCents: line.qty * line.unitCents, discountCents: 0 }));
  const applied = [];
  for (const promo of promos) {
    const parts = discountsFor(promo, state);
    let total = 0;
    parts.forEach((d, i) => {
      state[i].discountCents += d;
      total += d;
    });
    if (total > 0) applied.push({ id: promo.id, label: promo.label ?? promo.id, discountCents: total });
  }
  const outLines = state.map((s) => ({
    ...s.line,
    subtotalCents: s.subtotalCents,
    discountCents: s.discountCents,
    netCents: s.subtotalCents - s.discountCents,
  }));
  const sum = (k) => outLines.reduce((a, l) => a + l[k], 0);
  return {
    lines: outLines,
    applied,
    subtotalCents: sum('subtotalCents'),
    discountCents: sum('discountCents'),
    netCents: sum('netCents'),
  };
}

export function applyPromotions(lines, promotions, options = {}) {
  const { now, couponCodes = [] } = options;
  if (typeof now !== 'number' || !Number.isFinite(now)) throw new TypeError('options.now must be a finite number');

  const seen = new Set();
  for (const promo of promotions) {
    validatePromotion(promo);
    if (seen.has(promo.id)) throw new PromotionError(`duplicate promotion id ${promo.id}`, 'DUPLICATE_ID', promo.id);
    seen.add(promo.id);
  }

  const active = promotions
    .map((promo, index) => ({ promo, index }))
    .filter(({ promo }) => isActive(promo, now, couponCodes))
    .sort((a, b) => (a.promo.priority ?? DEFAULT_PRIORITY) - (b.promo.priority ?? DEFAULT_PRIORITY) || a.index - b.index)
    .map(({ promo }) => promo);

  let best = run(lines, active.filter((p) => !p.exclusive));
  for (const promo of active.filter((p) => p.exclusive)) {
    const candidate = run(lines, [promo]);
    if (candidate.discountCents > best.discountCents) best = candidate;
  }

  const unmatchedCodes = [];
  for (const raw of couponCodes) {
    const code = normCode(raw);
    if (!code || unmatchedCodes.includes(code)) continue;
    const known = promotions.some((p) => p.code !== undefined && normCode(p.code) === code && inWindow(p, now));
    if (!known) unmatchedCodes.push(code);
  }

  return { ...best, unmatchedCodes };
}
