const FIELDS = ['hits', 'misses', 'sets', 'deletes', 'evictions', 'expirations', 'invalidations'];

export class CacheStats {
  constructor() {
    this.reset();
  }

  count(field, n = 1) {
    if (!FIELDS.includes(field)) throw new TypeError(`unknown stats field: ${field}`);
    this[field] += n;
  }

  reset() {
    for (const field of FIELDS) this[field] = 0;
  }

  // Fraction of lookups that were hits, 0 when there were no lookups.
  get hitRatio() {
    const lookups = this.hits + this.misses;
    return lookups === 0 ? 0 : this.hits / lookups;
  }

  toJSON() {
    const out = {};
    for (const field of FIELDS) out[field] = this[field];
    out.hitRatio = this.hitRatio;
    return out;
  }
}
