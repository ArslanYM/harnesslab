// Helpers for looking at the event list an orchestrator run produces.

/** Events of one type, optionally for one task. */
export function eventsOfType(events, type, task) {
  return events.filter((e) => e.type === type && (task === undefined || e.task === task));
}

/** Number of attempts each task made (tasks that never started are absent). */
export function attemptCounts(events) {
  const counts = {};
  for (const e of events) {
    if (e.type === 'start') counts[e.task] = (counts[e.task] ?? 0) + 1;
  }
  return counts;
}

/**
 * Busy intervals per task: [{ start, end, attempt, ok }] built from start/success/failure/retry
 * events. A retry event closes the attempt as not ok.
 */
export function intervals(events) {
  const open = new Map();
  const out = {};
  for (const e of events) {
    if (e.type === 'start') {
      open.set(e.task, e);
      continue;
    }
    if (e.type !== 'success' && e.type !== 'failure' && e.type !== 'retry') continue;
    const started = open.get(e.task);
    if (!started) continue;
    open.delete(e.task);
    (out[e.task] ??= []).push({ start: started.time, end: e.time, attempt: started.attempt, ok: e.type === 'success' });
  }
  return out;
}

/** The highest number of tasks that were running at the same time. */
export function peakConcurrency(events) {
  let running = 0;
  let peak = 0;
  const active = new Set();
  for (const e of events) {
    if (e.type === 'start' && !active.has(e.task)) {
      active.add(e.task);
      running += 1;
      peak = Math.max(peak, running);
    } else if ((e.type === 'success' || e.type === 'failure') && active.has(e.task)) {
      active.delete(e.task);
      running -= 1;
    }
  }
  return peak;
}
