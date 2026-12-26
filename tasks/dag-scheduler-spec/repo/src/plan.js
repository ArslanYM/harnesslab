// Build an execution plan for some targets of a workflow.
//
// planTargets(dag, targets, { workers }) selects the targets plus everything they need, simulates
// running them on `workers` workers and returns:
//   {
//     targets,                // as given
//     jobs,                   // selected job ids in topological order
//     levels,                 // dag.levels() of the selection
//     criticalPath,           // { length, path } of the selection
//     schedule,               // { makespan, slots } of the selection
//     utilization,            // busy time / (workers * makespan), 0 when makespan is 0
//     slack,                  // per job: latest start that would not delay the makespan, minus actual start
//   }

import { utilization } from './stats.js';

export class PlanError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PlanError';
  }
}

/**
 * Latest start per job (backward pass over the selection) given the makespan.
 * latestFinish(n) = makespan for sinks, min(latestStart(successors)) otherwise.
 */
export function latestStarts(dag, makespan) {
  const order = dag.topoOrder();
  const latest = new Map();
  for (let i = order.length - 1; i >= 0; i--) {
    const id = order[i];
    const succ = dag.successors(id);
    const latestFinish = succ.length ? Math.min(...succ.map((s) => latest.get(s))) : makespan;
    latest.set(id, latestFinish - dag.node(id).duration);
  }
  return latest;
}

export function planTargets(dag, targets, { workers = 1 } = {}) {
  if (!Array.isArray(targets) || targets.length === 0) throw new PlanError('at least one target is required');
  for (const t of targets) {
    if (!dag.hasNode(t)) throw new PlanError(`unknown target "${t}"`);
  }
  const selection = dag.subgraph(targets);
  const schedule = selection.schedule({ workers });
  const latest = latestStarts(selection, schedule.makespan);
  const slack = {};
  for (const slot of schedule.slots) slack[slot.id] = latest.get(slot.id) - slot.start;
  return {
    targets: [...targets],
    jobs: selection.topoOrder(),
    levels: selection.levels(),
    criticalPath: selection.criticalPath(),
    schedule,
    utilization: utilization(schedule, workers),
    slack,
  };
}

/** Jobs that could be dropped without affecting any target (not in the selection). */
export function unusedJobs(dag, targets) {
  const selection = dag.subgraph(targets);
  return dag.nodes().filter((id) => !selection.hasNode(id));
}

/** Which targets are affected (would need re-running) when `changed` jobs change. */
export function affectedTargets(dag, targets, changed) {
  const dirty = new Set();
  for (const id of changed) {
    if (!dag.hasNode(id)) throw new PlanError(`unknown job "${id}"`);
    dirty.add(id);
    for (const d of dag.descendants(id)) dirty.add(d);
  }
  return targets.filter((t) => dirty.has(t));
}
