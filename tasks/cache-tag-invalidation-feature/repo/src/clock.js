// Clocks are objects with a `now()` method returning milliseconds.

export const systemClock = Object.freeze({
  now: () => Date.now(),
});

// A clock that only moves when told to. Used by tests and simulations.
export function createManualClock(start = 0) {
  let current = start;
  return {
    now: () => current,
    advance(ms) {
      if (!Number.isFinite(ms) || ms < 0) {
        throw new RangeError('advance() needs a non-negative number of ms');
      }
      current += ms;
      return current;
    },
    set(time) {
      if (!Number.isFinite(time)) throw new RangeError('set() needs a finite time');
      current = time;
      return current;
    },
  };
}
