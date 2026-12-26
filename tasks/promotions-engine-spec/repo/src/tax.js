// Sales tax per region and tax class. Tax is computed per line on the line's net (post-discount) amount.
import { percentOf, sumCents } from './money.js';

export class TaxError extends Error {
  constructor(message) {
    super(message);
    this.name = 'TaxError';
  }
}

export const REGIONS = Object.freeze({
  'US-CA': Object.freeze({ currency: 'USD', rates: Object.freeze({ standard: 7.25, reduced: 0, zero: 0 }) }),
  'US-NY': Object.freeze({ currency: 'USD', rates: Object.freeze({ standard: 8, reduced: 4, zero: 0 }) }),
  'US-OR': Object.freeze({ currency: 'USD', rates: Object.freeze({ standard: 0, reduced: 0, zero: 0 }) }),
});

export function getRegion(code) {
  const region = REGIONS[code];
  if (!region) throw new TaxError(`unknown tax region ${code}`);
  return region;
}

export function rateFor(region, taxClass) {
  const rate = region.rates[taxClass];
  if (rate === undefined) throw new TaxError(`region has no rate for tax class ${taxClass}`);
  return rate;
}

/**
 * Compute tax for lines that already carry `netCents` and `taxClass`.
 * Returns { lines: [{ ...line, taxCents }], taxCents, byRate: { [rate]: cents } }.
 */
export function computeTax(lines, regionCode) {
  const region = getRegion(regionCode);
  const byRate = {};
  const taxed = lines.map((line) => {
    if (!Number.isInteger(line.netCents) || line.netCents < 0) {
      throw new TaxError(`line ${line.sku} has an invalid net amount`);
    }
    const rate = rateFor(region, line.taxClass);
    const taxCents = percentOf(line.netCents, rate);
    if (taxCents > 0) byRate[rate] = (byRate[rate] ?? 0) + taxCents;
    return { ...line, taxCents };
  });
  return { lines: taxed, taxCents: sumCents(taxed.map((l) => l.taxCents)), byRate };
}
