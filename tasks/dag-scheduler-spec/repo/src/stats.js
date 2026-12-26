// Statistics over a schedule ({ makespan, slots: [{ id, worker, start, end }] }).

/** Total time workers spent running jobs. */
export function busyTime(schedule) {
  return schedule.slots.reduce((sum, s) => sum + (s.end - s.start), 0);
}

/** Fraction of worker time spent busy, rounded to 3 decimals; 0 for an empty schedule. */
export function utilization(schedule, workers) {
  if (schedule.makespan === 0) return 0;
  return Math.round((busyTime(schedule) / (workers * schedule.makespan)) * 1000) / 1000;
}

/** Busy time per worker index, as an array of length `workers`. */
export function perWorker(schedule, workers) {
  const out = new Array(workers).fill(0);
  for (const s of schedule.slots) out[s.worker] += s.end - s.start;
  return out;
}

/** Idle gaps per worker: [{ worker, start, end }] between 0 and the makespan. */
export function idleGaps(schedule, workers) {
  const gaps = [];
  for (let w = 0; w < workers; w++) {
    const mine = schedule.slots.filter((s) => s.worker === w).sort((a, b) => a.start - b.start);
    let t = 0;
    for (const s of mine) {
      if (s.start > t) gaps.push({ worker: w, start: t, end: s.start });
      t = Math.max(t, s.end);
    }
    if (t < schedule.makespan) gaps.push({ worker: w, start: t, end: schedule.makespan });
  }
  return gaps;
}
