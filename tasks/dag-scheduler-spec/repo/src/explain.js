// Explain a schedule: why does a job start when it does?
//
// A job starts at time t either because its last predecessor finished at t ("waited for <pred>"),
// or because it was ready earlier but every worker was busy ("waited for a worker"), or because it
// had nothing to wait for (t = 0, "ready at start").

export function explainStart(dag, schedule, id) {
  const slot = schedule.slots.find((s) => s.id === id);
  if (!slot) throw new Error(`job "${id}" is not in the schedule`);
  const preds = dag.predecessors(id);
  const ends = preds.map((p) => {
    const ps = schedule.slots.find((s) => s.id === p);
    return { id: p, end: ps ? ps.end : 0 };
  });
  const readyAt = ends.length ? Math.max(...ends.map((e) => e.end)) : 0;
  if (slot.start === 0 && readyAt === 0) return { id, start: 0, reason: 'ready at start', blockedBy: null };
  if (slot.start > readyAt) return { id, start: slot.start, readyAt, reason: 'waited for a worker', blockedBy: null };
  const last = ends.filter((e) => e.end === readyAt).map((e) => e.id);
  return { id, start: slot.start, readyAt, reason: `waited for ${last.join(', ')}`, blockedBy: last };
}

/**
 * Follow "waited for" links back from a job to a job that was ready at start, returning the
 * chain of job ids that determined its start time (earliest first).
 */
export function blockingChain(dag, schedule, id) {
  const chain = [id];
  let current = explainStart(dag, schedule, id);
  while (current.blockedBy && current.blockedBy.length) {
    const next = current.blockedBy[0];
    chain.unshift(next);
    current = explainStart(dag, schedule, next);
  }
  return chain;
}

/** For every job: start, ready time and reason, in schedule order. */
export function explainAll(dag, schedule) {
  return schedule.slots.map((s) => explainStart(dag, schedule, s.id));
}
