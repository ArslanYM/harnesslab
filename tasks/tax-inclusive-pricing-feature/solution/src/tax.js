// Tax calculation. All rates come from the region (see regions.js).
import { assertCents, percentOf, roundHalfUp } from './money.js';

/** Tax to ADD on top of a net amount at `rate` percent, rounded half-up. */
export function taxOn(netCents, rate) {
  return percentOf(netCents, rate);
}

/** Tax CONTAINED in a tax-inclusive amount at `rate` percent, rounded half-up. */
export function extractTax(grossCents, rate) {
  assertCents(grossCents);
  if (grossCents < 0) throw new RangeError('extractTax expects a non-negative amount');
  return roundHalfUp((grossCents * rate) / (100 + rate));
}

/** Tax for an amount in this region: extracted when prices include tax, added on top otherwise. */
export function taxFor(cents, rate, region) {
  return region.pricesIncludeTax ? extractTax(cents, rate) : taxOn(cents, rate);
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
    return { ...line, taxRate, taxCents: taxFor(line.netCents, taxRate, region) };
  });
}

/** Tax on the shipping charge: standard rate when the region taxes shipping, else 0. */
export function shippingTax(shippingCents, region) {
  if (!region.taxShipping || shippingCents === 0) return { taxRate: 0, taxCents: 0 };
  const taxRate = region.rates.standard;
  return { taxRate, taxCents: taxFor(shippingCents, taxRate, region) };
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
