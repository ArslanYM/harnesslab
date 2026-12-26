// Task graph: validation, cycle detection, ordering.

import { GraphError, CycleError } from './errors.js';
import { normalizeRetry } from './retry.js';

function normalizeTask(def, index) {
  if (!def || typeof def !== 'object') throw new GraphError(`task at index ${index} must be an object`);
  const { name } = def;
  if (typeof name !== 'string' || name.trim() === '') throw new GraphError(`task at index ${index} must have a name`);
  if (typeof def.run !== 'function') throw new GraphError(`task "${name}" must have a run function`, name);
  const deps = def.deps ?? [];
  if (!Array.isArray(deps) || deps.some((d) => typeof d !== 'string')) {
    throw new GraphError(`deps of task "${name}" must be an array of names`, name);
  }
  const priority = def.priority ?? 0;
  if (!Number.isInteger(priority)) throw new GraphError(`priority of task "${name}" must be an integer`, name);
  return { name, run: def.run, deps: [...new Set(deps)], priority, index, retry: normalizeRetry(def.retry, name) };
}

/**
 * Validate task definitions and build the graph:
 *   { tasks: Map<name, task>, dependents: Map<name, name[]>, order: name[] }
 * `order` is the topological order used for scheduling.
 */
export function buildGraph(defs) {
  if (!Array.isArray(defs)) throw new GraphError('tasks must be an array');
  const tasks = new Map();
  defs.forEach((def, i) => {
    const task = normalizeTask(def, i);
    if (tasks.has(task.name)) throw new GraphError(`duplicate task "${task.name}"`, task.name);
    tasks.set(task.name, task);
  });
  const dependents = new Map([...tasks.keys()].map((n) => [n, []]));
  for (const task of tasks.values()) {
    for (const dep of task.deps) {
      if (!tasks.has(dep)) throw new GraphError(`task "${task.name}" depends on unknown task "${dep}"`, task.name);
      dependents.get(dep).push(task.name);
    }
  }
  const cycle = findCycle(tasks);
  if (cycle) throw new CycleError(cycle);
  const graph = { tasks, dependents, order: [] };
  graph.order = topoSort(graph);
  return graph;
}

/** First cycle found by a depth-first search in declaration order, as [a, ..., a], or null. */
export function findCycle(tasks) {
  const state = new Map();
  const path = [];
  const visit = (name) => {
    state.set(name, 'active');
    path.push(name);
    for (const dep of tasks.get(name).deps) {
      if (state.get(dep) === 'active') return [...path.slice(path.indexOf(dep)), dep];
      if (!state.has(dep)) {
        const cycle = visit(dep);
        if (cycle) return cycle;
      }
    }
    path.pop();
    state.set(name, 'done');
    return null;
  };
  for (const name of tasks.keys()) {
    if (state.has(name)) continue;
    const cycle = visit(name);
    if (cycle) return cycle;
  }
  return null;
}

const byPriority = (tasks) => (a, b) => {
  const x = tasks.get(a);
  const y = tasks.get(b);
  return y.priority - x.priority || x.index - y.index;
};

/** Kahn's algorithm. Among ready tasks: higher priority first, then declaration order. */
export function topoSort(graph) {
  const { tasks, dependents } = graph;
  const compare = byPriority(tasks);
  const waiting = new Map([...tasks.values()].map((t) => [t.name, t.deps.length]));
  const ready = [...tasks.keys()].filter((n) => waiting.get(n) === 0).sort(compare);
  const order = [];
  while (ready.length) {
    const name = ready.shift();
    order.push(name);
    for (const child of dependents.get(name)) {
      waiting.set(child, waiting.get(child) - 1);
      if (waiting.get(child) === 0) {
        ready.push(child);
        ready.sort(compare);
      }
    }
  }
  return order;
}

/**
 * Group tasks into levels: level 0 has no deps, level n tasks depend on something in level n-1
 * and nothing deeper. Each level lists tasks in declaration order.
 */
export function executionLevels(graph) {
  const level = new Map();
  for (const name of graph.order) {
    const deps = graph.tasks.get(name).deps;
    level.set(name, deps.length === 0 ? 0 : 1 + Math.max(...deps.map((d) => level.get(d))));
  }
  const levels = [];
  for (const task of graph.tasks.values()) {
    const l = level.get(task.name);
    (levels[l] ??= []).push(task.name);
  }
  return levels;
}

/** All tasks that depend on `name`, directly or transitively, in topological order. */
export function transitiveDependents(graph, name) {
  const seen = new Set();
  const stack = [...(graph.dependents.get(name) ?? [])];
  while (stack.length) {
    const next = stack.pop();
    if (seen.has(next)) continue;
    seen.add(next);
    stack.push(...graph.dependents.get(next));
  }
  return graph.order.filter((n) => seen.has(n));
}
