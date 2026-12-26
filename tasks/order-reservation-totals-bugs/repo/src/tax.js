// Sales tax by region and product tax class.
import { percentOf } from './money.js';

export class TaxError extends Error {
  constructor(message) {
    super(message);
    this.name = 'TaxError';
  }
}

export const TAX_RATES = Object.freeze({
  'US-NY': Object.freeze({ standard: 8, reduced: 4, exempt: 0 }),
  'US-TX': Object.freeze({ standard: 6.25, reduced: 6.25, exempt: 0 }),
  'US-DE': Object.freeze({ standard: 0, reduced: 0, exempt: 0 }),
});

export function ratesFor(region) {
  const rates = TAX_RATES[region];
  if (!rates) throw new TaxError(`unknown region ${region}`);
  return rates;
}

/**
 * Tax for each line, computed on the line's taxable amount and rounded per line.
 * The taxable amount is the line's net amount when known, else its subtotal.
 * Returns { lines: [{ ...line, taxRate, taxCents }], taxCents }.
 */
export function computeTax(lines, region) {
  const rates = ratesFor(region);
  let total = 0;
  const out = lines.map((line) => {
    const taxRate = rates[line.taxClass];
    if (taxRate === undefined) throw new TaxError(`no rate for tax class ${line.taxClass} in ${region}`);
    const taxable = line.netCents ?? line.subtotalCents;
    const taxCents = percentOf(taxable, taxRate);
    total += taxCents;
    return { ...line, taxRate, taxCents };
  });
  return { lines: out, taxCents: total };
}
