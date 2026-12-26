// Executor: runs a task graph with a concurrency limit and retries.

import { TaskFailedError } from './errors.js';
import { shouldRetry, backoffDelay } from './retry.js';
import { buildGraph, transitiveDependents } from './graph.js';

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
