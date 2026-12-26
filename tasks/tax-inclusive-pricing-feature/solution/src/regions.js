// Tax regions: currency, tax rates per tax class, and how shipping is taxed.
import { CURRENCIES } from './money.js';

export class RegionError extends Error {
  constructor(message) {
    super(message);
    this.name = 'RegionError';
  }
}

export const TAX_CLASSES = Object.freeze(['standard', 'reduced', 'exempt']);

/**
 * Validate a region config and return a frozen, normalised copy:
 *   { code, currency, rates: { standard, reduced, exempt }, taxShipping, taxLabel, freeShippingOverCents, pricesIncludeTax }
 *
 * - currency: one of CURRENCIES
 * - rates: a percentage between 0 and 100 for every tax class; `exempt` must be 0
 * - taxShipping (default false): whether shipping is taxed at the standard rate
 * - taxLabel (default 'Tax'): what the tax is called on invoices, e.g. 'Sales tax'
 * - freeShippingOverCents (default null): orders whose goods total reaches this ship free
 * - pricesIncludeTax (default false): catalog prices, discounts and shipping already include tax
 */
export function parseRegionConfig(code, config) {
  if (typeof code !== 'string' || !/^[A-Z]{2}(-[A-Z]{2})?$/.test(code)) {
    throw new RegionError(`invalid region code ${code}`);
  }
  if (!config || typeof config !== 'object') throw new RegionError(`${code}: config must be an object`);
  if (!CURRENCIES.includes(config.currency)) throw new RegionError(`${code}: unsupported currency ${config.currency}`);

  const rates = {};
  for (const cls of TAX_CLASSES) {
    const rate = config.rates?.[cls];
    if (typeof rate !== 'number' || !Number.isFinite(rate) || rate < 0 || rate > 100) {
      throw new RegionError(`${code}: rate for ${cls} must be a percentage between 0 and 100`);
    }
    rates[cls] = rate;
  }
  if (rates.exempt !== 0) throw new RegionError(`${code}: exempt rate must be 0`);

  const taxShipping = config.taxShipping ?? false;
  if (typeof taxShipping !== 'boolean') throw new RegionError(`${code}: taxShipping must be a boolean`);

  const taxLabel = config.taxLabel ?? 'Tax';
  if (typeof taxLabel !== 'string' || !taxLabel.trim()) throw new RegionError(`${code}: taxLabel must be a non-empty string`);

  const freeShippingOverCents = config.freeShippingOverCents ?? null;
  if (freeShippingOverCents !== null && !(Number.isInteger(freeShippingOverCents) && freeShippingOverCents >= 0)) {
    throw new RegionError(`${code}: freeShippingOverCents must be a non-negative integer`);
  }

  const pricesIncludeTax = config.pricesIncludeTax ?? false;
  if (typeof pricesIncludeTax !== 'boolean') throw new RegionError(`${code}: pricesIncludeTax must be a boolean`);

  return Object.freeze({
    code,
    currency: config.currency,
    rates: Object.freeze(rates),
    taxShipping,
    taxLabel: taxLabel.trim(),
    freeShippingOverCents,
    pricesIncludeTax,
  });
}

const registry = new Map();

/** Register (or replace) a region. Returns the normalised region. */
export function defineRegion(code, config) {
  const region = parseRegionConfig(code, config);
  registry.set(code, region);
  return region;
}

export function getRegion(code) {
  const region = registry.get(code);
  if (!region) throw new RegionError(`unknown region ${code}`);
  return region;
}

export function listRegions() {
  return [...registry.keys()].sort();
}

defineRegion('US-CA', {
  currency: 'USD',
  rates: { standard: 7.25, reduced: 0, exempt: 0 },
  taxLabel: 'Sales tax',
});
defineRegion('US-NY', {
  currency: 'USD',
  rates: { standard: 8, reduced: 4, exempt: 0 },
  taxShipping: true,
  taxLabel: 'Sales tax',
  freeShippingOverCents: 10000,
});
defineRegion('US-OR', {
  currency: 'USD',
  rates: { standard: 0, reduced: 0, exempt: 0 },
});
defineRegion('DE', {
  currency: 'EUR',
  rates: { standard: 19, reduced: 7, exempt: 0 },
  taxShipping: true,
  taxLabel: 'VAT',
  pricesIncludeTax: true,
});
defineRegion('GB', {
  currency: 'GBP',
  rates: { standard: 20, reduced: 5, exempt: 0 },
  taxShipping: true,
  taxLabel: 'VAT',
  freeShippingOverCents: 5000,
  pricesIncludeTax: true,
});
