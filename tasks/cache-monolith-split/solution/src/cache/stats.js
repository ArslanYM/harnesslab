import { CacheError } from './errors.js';

export const STAT_NAMES = ['hits', 'misses', 'sets', 'deletes', 'evictions', 'expirations', 'invalidations'];

export class CacheStats {
  constructor() {
    this.reset();
  }

  reset() {
    for (const name of STAT_NAMES) this[name] = 0;
  }

  record(name, amount = 1) {
    if (!STAT_NAMES.includes(name)) {
      throw new CacheError(`unknown stat: ${name}`, 'ESTAT');
    }
    this[name] += amount;
  }

  hitRate() {
    const lookups = this.hits + this.misses;
    if (lookups === 0) return 0;
    return Math.round((this.hits / lookups) * 10000) / 10000;
  }

  snapshot() {
    const out = {};
    for (const name of STAT_NAMES) out[name] = this[name];
    out.hitRate = this.hitRate();
    return out;
  }
}
