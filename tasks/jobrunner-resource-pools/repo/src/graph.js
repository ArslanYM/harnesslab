// Dependency graph for jobs: validation, cycle detection and a deterministic topological order.
//
// A job is { name, after: string[] , ... }. `after` lists the jobs that must SUCCEED before it may start.
// Topological order is Kahn's algorithm where, among jobs that are ready at the same time, the one
// declared first wins. That order is also the scheduler's priority order.

import { CycleError, SchedulerError } from './errors.js';

/**
 * Build the graph. Throws SchedulerError for duplicate names or unknown dependencies,
 * and CycleError (with the offending cycle) when the dependencies are not acyclic.
 */
export function buildGraph(jobs) {
  if (!Array.isArray(jobs)) throw new SchedulerError('jobs must be an array');
  const byName = new Map();
  const index = new Map();
  jobs.forEach((job, i) => {
    if (!job || typeof job.name !== 'string' || job.name === '') throw new SchedulerError(`job at index ${i} has no name`);
    if (byName.has(job.name)) throw new SchedulerError(`duplicate job "${job.name}"`);
    byName.set(job.name, job);
    index.set(job.name, i);
  });

  const deps = new Map();
  const dependents = new Map();
  for (const job of jobs) dependents.set(job.name, []);
  for (const job of jobs) {
    const after = job.after ?? [];
    const seen = new Set();
    for (const dep of after) {
      if (!byName.has(dep)) throw new SchedulerError(`unknown dependency "${dep}" for job "${job.name}"`);
      if (seen.has(dep)) continue;
      seen.add(dep);
      dependents.get(dep).push(job.name);
    }
    deps.set(job.name, [...seen]);
  }

  const cycle = findCycle(jobs.map((j) => j.name), deps);
  if (cycle) throw new CycleError(cycle);

  const order = topoOrder(jobs.map((j) => j.name), deps, dependents, index);
  const rank = new Map(order.map((name, i) => [name, i]));
  return { byName, deps, dependents, order, rank };
}

/**
 * Depth-first search in declaration order. Returns the first cycle found as
 * [a, b, ..., a] (following dependency edges), or null.
 */
export function findCycle(names, deps) {
  const WHITE = 0;
  const GREY = 1;
  const BLACK = 2;
  const color = new Map(names.map((n) => [n, WHITE]));
  const stack = [];

  const visit = (name) => {
    color.set(name, GREY);
    stack.push(name);
    for (const dep of deps.get(name) ?? []) {
      const c = color.get(dep);
      if (c === GREY) {
        const start = stack.indexOf(dep);
        return [...stack.slice(start), dep];
      }
      if (c === WHITE) {
        const found = visit(dep);
        if (found) return found;
      }
    }
    stack.pop();
    color.set(name, BLACK);
    return null;
  };

  for (const name of names) {
    if (color.get(name) !== WHITE) continue;
    const found = visit(name);
    if (found) return found;
  }
  return null;
}

/** Kahn's algorithm; ties broken by declaration index. */
function topoOrder(names, deps, dependents, index) {
  const remaining = new Map(names.map((n) => [n, deps.get(n).length]));
  const ready = names.filter((n) => remaining.get(n) === 0);
  const order = [];
  while (ready.length) {
    const name = ready.shift();
    order.push(name);
    for (const child of dependents.get(name)) {
      const left = remaining.get(child) - 1;
      remaining.set(child, left);
      if (left === 0) insertSorted(ready, child, index);
    }
  }
  return order;
}

function insertSorted(list, name, index) {
  const key = index.get(name);
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (index.get(list[mid]) < key) lo = mid + 1;
    else hi = mid;
  }
  list.splice(lo, 0, name);
}

/** Every job that (directly or indirectly) depends on `name`, in topological order. */
export function transitiveDependents(graph, name) {
  const found = new Set();
  const queue = [...(graph.dependents.get(name) ?? [])];
  while (queue.length) {
    const next = queue.shift();
    if (found.has(next)) continue;
    found.add(next);
    queue.push(...graph.dependents.get(next));
  }
  return [...found].sort((a, b) => graph.rank.get(a) - graph.rank.get(b));
}

/** Every job that `name` (directly or indirectly) depends on, in topological order. */
export function transitiveDependencies(graph, name) {
  const found = new Set();
  const queue = [...(graph.deps.get(name) ?? [])];
  while (queue.length) {
    const next = queue.shift();
    if (found.has(next)) continue;
    found.add(next);
    queue.push(...graph.deps.get(next));
  }
  return [...found].sort((a, b) => graph.rank.get(a) - graph.rank.get(b));
}
