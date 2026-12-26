// Task orchestrator: runs async tasks in dependency order with a concurrency limit and
// per-task retry policies. Time comes from an injected clock ({ now(), sleep(ms) }) so the
// whole thing can be driven by a fake clock in tests.
//
// A task definition is:
//   {
//     name: string,                      unique, non-empty
//     run: async (ctx) => value,         ctx = { attempt, now, sleep, results }
//     deps?: string[],                   tasks that must succeed first
//     priority?: integer,                higher starts first among ready tasks (default 0)
//     retry?: { attempts, delay, factor, maxDelay, retryOn }
//   }

// ---------------------------------------------------------------------------------------------
// Errors

/** The task definitions do not form a valid graph. `task` names the offending task (or null). */
export class GraphError extends Error {
  constructor(message, task = null) {
    super(message);
    this.name = 'GraphError';
    this.task = task;
  }
}

/** The dependencies contain a cycle. `cycle` is [a, b, ..., a]. */
export class CycleError extends GraphError {
  constructor(cycle) {
    super(`cycle detected: ${cycle.join(' -> ')}`, cycle[0]);
    this.name = 'CycleError';
    this.cycle = cycle;
  }
}

/** A task failed permanently (no retries left, or the error was not retryable). */
export class TaskFailedError extends Error {
  constructor(task, attempts, cause) {
    super(`task "${task}" failed after ${attempts} attempt${attempts === 1 ? '' : 's'}: ${cause?.message ?? cause}`, { cause });
    this.name = 'TaskFailedError';
    this.task = task;
    this.attempts = attempts;
  }
}

// ---------------------------------------------------------------------------------------------
// Retry policy

export const DEFAULT_RETRY = Object.freeze({
  attempts: 1,
  delay: 0,
  factor: 2,
  maxDelay: Infinity,
  retryOn: () => true,
});

const isNonNegative = (n) => typeof n === 'number' && !Number.isNaN(n) && n >= 0;

/** Fill in defaults and validate a retry option object. Throws GraphError naming the task. */
export function normalizeRetry(options, taskName) {
  if (options === undefined || options === null) return DEFAULT_RETRY;
  if (typeof options !== 'object') throw new GraphError(`retry for task "${taskName}" must be an object`, taskName);
  const policy = { ...DEFAULT_RETRY, ...options };
  if (!Number.isInteger(policy.attempts) || policy.attempts < 1) {
    throw new GraphError(`retry.attempts for task "${taskName}" must be a positive integer`, taskName);
  }
  for (const key of ['delay', 'maxDelay']) {
    if (!isNonNegative(policy[key])) {
      throw new GraphError(`retry.${key} for task "${taskName}" must be a non-negative number`, taskName);
    }
  }
  if (typeof policy.factor !== 'number' || !(policy.factor >= 1)) {
    throw new GraphError(`retry.factor for task "${taskName}" must be a number >= 1`, taskName);
  }
  if (typeof policy.retryOn !== 'function') {
    throw new GraphError(`retry.retryOn for task "${taskName}" must be a function`, taskName);
  }
  return Object.freeze(policy);
}

/** Delay before the retry that follows failed attempt number `attempt` (1-based). */
export function backoffDelay(policy, attempt) {
  return Math.min(policy.maxDelay, policy.delay * policy.factor ** (attempt - 1));
}

/** Whether a failure of attempt number `attempt` with `error` should be retried. */
export function shouldRetry(policy, error, attempt) {
  if (attempt >= policy.attempts) return false;
  return Boolean(policy.retryOn(error, attempt));
}

// ---------------------------------------------------------------------------------------------
// Graph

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

// ---------------------------------------------------------------------------------------------
// Executor

export const realClock = Object.freeze({
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
});

/**
 * Run the tasks. Options:
 *   concurrency  max tasks in flight (positive integer or Infinity, default Infinity)
 *   clock        { now(), sleep(ms) } (default realClock)
 *   failFast     default true: after the first permanent failure start nothing new, wait for
 *                running tasks, then reject with that TaskFailedError.
 *                false: keep going; dependents of failed tasks are skipped; resolve with a report.
 *   onEvent      called with every event as it happens
 *
 * Resolves to { status, results, errors, events, duration } where status maps every task to
 * 'succeeded' | 'failed' | 'skipped', results maps succeeded tasks to their value and errors maps
 * failed tasks to their TaskFailedError. Events are { type, task, attempt?, time, delay?, error? }
 * with type 'start' | 'retry' | 'success' | 'failure' | 'skip'.
 */
export async function orchestrate(defs, options = {}) {
  const { concurrency = Infinity, clock = realClock, failFast = true, onEvent } = options;
  if (concurrency !== Infinity && (!Number.isInteger(concurrency) || concurrency < 1)) {
    throw new RangeError(`concurrency must be a positive integer or Infinity, got ${concurrency}`);
  }
  const graph = buildGraph(defs);
  const rank = new Map(graph.order.map((n, i) => [n, i]));
  const startedAt = clock.now();

  const status = {};
  const results = {};
  const errors = {};
  const events = [];
  const emit = (type, task, extra = {}) => {
    const event = { type, task, ...extra, time: clock.now() - startedAt };
    events.push(event);
    if (onEvent) onEvent(event);
  };

  const runOne = async (name) => {
    const task = graph.tasks.get(name);
    const depResults = Object.fromEntries(task.deps.map((d) => [d, results[d]]));
    for (let attempt = 1; ; attempt++) {
      emit('start', name, { attempt });
      try {
        const value = await task.run({ attempt, now: () => clock.now(), sleep: (ms) => clock.sleep(ms), results: depResults });
        results[name] = value;
        status[name] = 'succeeded';
        emit('success', name, { attempt });
        return;
      } catch (error) {
        if (shouldRetry(task.retry, error, attempt)) {
          const delay = backoffDelay(task.retry, attempt);
          emit('retry', name, { attempt, delay, error: error?.message ?? String(error) });
          await clock.sleep(delay);
          continue;
        }
        status[name] = 'failed';
        errors[name] = new TaskFailedError(name, attempt, error);
        emit('failure', name, { attempt, error: error?.message ?? String(error) });
        return;
      }
    }
  };

  const waiting = new Map([...graph.tasks.values()].map((t) => [t.name, t.deps.length]));
  const ready = graph.order.filter((n) => waiting.get(n) === 0);
  const running = new Map();
  let firstFailure = null;

  const enqueue = (name) => {
    const r = rank.get(name);
    let i = ready.findIndex((other) => rank.get(other) > r);
    if (i === -1) i = ready.length;
    ready.splice(i, 0, name);
  };

  while (ready.length > 0 || running.size > 0) {
    while (ready.length > 0 && running.size < concurrency && firstFailure === null) {
      const name = ready.shift();
      running.set(name, runOne(name).then(() => name));
    }
    if (running.size === 0) break;
    const done = await Promise.race(running.values());
    running.delete(done);

    if (status[done] === 'succeeded') {
      for (const child of graph.dependents.get(done)) {
        waiting.set(child, waiting.get(child) - 1);
        if (waiting.get(child) === 0 && status[child] === undefined) enqueue(child);
      }
    } else if (failFast) {
      firstFailure ??= errors[done];
    } else {
      for (const dependent of transitiveDependents(graph, done)) {
        if (status[dependent] !== undefined) continue;
        status[dependent] = 'skipped';
        emit('skip', dependent);
      }
    }
  }

  if (firstFailure) throw firstFailure;
  return { status, results, errors, events, duration: clock.now() - startedAt };
}
