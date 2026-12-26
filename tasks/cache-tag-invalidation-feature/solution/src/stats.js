import { StoreError } from './errors.js';

export const COUNTERS = Object.freeze(['hits', 'misses', 'writes', 'deletes', 'evictions', 'expired', 'invalidations']);

export class StatsRecorder {
  #counts = new Map();

  constructor(names = COUNTERS) {
    this.names = [...names];
    this.reset();
  }

  increment(name, by = 1) {
    if (!this.#counts.has(name)) {
      throw new StoreError(`unknown counter: ${name}`, 'EARG');
    }
    this.#counts.set(name, this.#counts.get(name) + by);
  }

  get(name) {
    return this.#counts.get(name) ?? 0;
  }

  reset() {
    for (const name of this.names) this.#counts.set(name, 0);
  }

  hitRatio() {
    const lookups = this.get('hits') + this.get('misses');
    return lookups === 0 ? 0 : this.get('hits') / lookups;
  }

  toJSON() {
    const out = {};
    for (const name of this.names) out[name] = this.#counts.get(name);
    out.hitRatio = this.hitRatio();
    return out;
  }
}
