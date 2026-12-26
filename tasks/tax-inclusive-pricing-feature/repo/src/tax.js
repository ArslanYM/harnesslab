// Tax calculation. All rates come from the region (see regions.js).
import { percentOf } from './money.js';

/** Tax to ADD on top of a net amount at `rate` percent, rounded half-up. */
export function taxOn(netCents, rate) {
  return percentOf(netCents, rate);
}

export function rateFor(region, taxClass) {
  const rate = region.rates[taxClass];
  if (rate === undefined) throw new RangeError(`region ${region.code} has no rate for ${taxClass}`);
  return rate;
}

/**
 * Tax for every line, rounded per line. Lines must have `netCents` and `taxClass`.
 * Returns new line objects with `taxRate` and `taxCents` added.
 */
export function taxLines(lines, region) {
  return lines.map((line) => {
    const taxRate = rateFor(region, line.taxClass);
    return { ...line, taxRate, taxCents: taxOn(line.netCents, taxRate) };
  });
}

/** Tax on the shipping charge: standard rate when the region taxes shipping, else 0. */
export function shippingTax(shippingCents, region) {
  if (!region.taxShipping || shippingCents === 0) return { taxRate: 0, taxCents: 0 };
  const taxRate = region.rates.standard;
  return { taxRate, taxCents: taxOn(shippingCents, taxRate) };
}

/**
 * Sum tax by rate: { '8': 176, '4': 20 }. Entries with zero tax are left out.
 * `entries` is a list of { taxRate, taxCents } (lines and shipping).
 */
export function taxByRate(entries) {
  const out = {};
  for (const { taxRate, taxCents } of entries) {
    if (taxCents === 0) continue;
    const key = String(taxRate);
    out[key] = (out[key] ?? 0) + taxCents;
  }
  return out;
}
