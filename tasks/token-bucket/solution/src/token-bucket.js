// Continuous-refill token bucket rate limiter.

export class TokenBucket {
  constructor({ capacity, refillPerSecond, now = Date.now } = {}) {
    if (typeof capacity !== 'number' || !Number.isFinite(capacity) || capacity <= 0) {
      throw new RangeError('capacity must be a finite number > 0');
    }
    if (typeof refillPerSecond !== 'number' || !Number.isFinite(refillPerSecond) || refillPerSecond < 0) {
      throw new RangeError('refillPerSecond must be a finite number >= 0');
    }
    this.capacity = capacity;
    this.refillPerSecond = refillPerSecond;
    this.now = now;
    this.tokens = capacity;
    this.last = now();
  }

  #refill() {
    const t = this.now();
    const elapsed = t - this.last;
    if (elapsed > 0) {
      this.tokens = Math.min(this.capacity, this.tokens + (elapsed / 1000) * this.refillPerSecond);
    }
    this.last = t;
  }

  available() {
    this.#refill();
    return this.tokens;
  }

  tryRemove(count = 1) {
    this.#refill();
    if (this.tokens >= count) {
      this.tokens -= count;
      return true;
    }
    return false;
  }

  retryAfterMs(count = 1) {
    const avail = this.available();
    if (avail >= count) return 0;
    return Math.ceil(((count - avail) * 1000) / this.refillPerSecond);
  }
}
