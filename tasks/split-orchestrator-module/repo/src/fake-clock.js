// A virtual clock for driving the orchestrator without real waiting.
//
// sleep(ms) returns a promise that resolves when virtual time reaches now + ms. Time only moves
// when nothing else can run: after the pending promise callbacks have drained, the clock jumps
// to the earliest timer and resolves it. Timers due at the same time resolve in the order they
// were created. No setTimeout is ever used.

export function createFakeClock(start = 0) {
  let current = start;
  let seq = 0;
  let pumpScheduled = false;
  const timers = [];

  const schedulePump = () => {
    if (pumpScheduled) return;
    pumpScheduled = true;
    setImmediate(pump);
  };

  function pump() {
    pumpScheduled = false;
    if (timers.length === 0) return;
    timers.sort((a, b) => a.at - b.at || a.seq - b.seq);
    const timer = timers.shift();
    current = Math.max(current, timer.at);
    timer.resolve();
    if (timers.length > 0) schedulePump();
  }

  return {
    now: () => current,
    sleep(ms) {
      if (typeof ms !== 'number' || Number.isNaN(ms) || ms < 0) {
        return Promise.reject(new RangeError(`invalid sleep duration: ${ms}`));
      }
      return new Promise((resolve) => {
        timers.push({ at: current + ms, seq: seq++, resolve });
        schedulePump();
      });
    },
    /** Number of sleeps that have not resolved yet. */
    pending: () => timers.length,
  };
}
