// Discrete-event simulation of running a job graph.
//
// Rules:
//  - A job may start once every job in its `after` list has SUCCEEDED and any retry backoff has elapsed.
//  - At most `concurrency` attempts run at the same time (default 1).
//  - When several jobs could start at the same moment, they start in topological order (see graph.js).
//  - One attempt takes `duration` simulated ms. Attempt k (1-based) fails when k <= job.failures.
//  - After failed attempt k, if k <= job.retries the job waits computeDelay(backoff, k) and becomes
//    ready again; otherwise the job FAILS and every job depending on it (directly or not) is SKIPPED.
//  - Waiting for a retry does not occupy a concurrency slot.
//  - A job with a `pool` also needs a free slot in that pool (options.pools maps name -> limit).
//    A job blocked only by its pool does not hold back lower-priority jobs that can run.
//
// runSchedule returns:
//   {
//     makespan,            // time the last attempt finished (0 for an empty graph)
//     concurrency,         // the limit that was used
//     jobs: [{ name, pool, status, attempts, start, end }],   // in topological order
//     pools: { [name]: { limit, peak } },                // peak = most attempts running at once
//     timeline: [{ time, type, job, attempt? }],         // see EVENT_TYPES
//   }
// status is 'succeeded' | 'failed' | 'skipped'; start/end are the first attempt's start and the last
// attempt's end (both null for skipped jobs).

import { buildGraph, transitiveDependents } from './graph.js';
import { EventQueue } from './clock.js';
import { parseBackoff, computeDelay, NO_BACKOFF } from './backoff.js';
import { SchedulerError } from './errors.js';

export const EVENT_TYPES = Object.freeze(['start', 'success', 'failure', 'retry', 'skip']);

function normalizeJob(job) {
  const duration = job.duration ?? 0;
  if (!Number.isInteger(duration) || duration < 0) throw new SchedulerError(`invalid duration for job "${job.name}"`);
  const retries = job.retries ?? 0;
  if (!Number.isInteger(retries) || retries < 0) throw new SchedulerError(`invalid retries for job "${job.name}"`);
  const failures = job.failures ?? 0;
  if (!Number.isInteger(failures) || failures < 0) throw new SchedulerError(`invalid failures for job "${job.name}"`);
  let backoff = job.backoff ?? NO_BACKOFF;
  if (typeof backoff === 'string') {
    try {
      backoff = parseBackoff(backoff);
    } catch (err) {
      throw new SchedulerError(`${err.message} for job "${job.name}"`);
    }
  }
  return { name: job.name, after: job.after ?? [], duration, retries, failures, backoff, pool: job.pool ?? null };
}

function validateConcurrency(value) {
  if (value === undefined || value === null) return 1;
  if (value === Infinity) return Infinity;
  if (!Number.isInteger(value) || value < 1) throw new SchedulerError(`invalid concurrency: ${value}`);
  return value;
}

function validatePools(pools, jobs) {
  const limits = new Map();
  for (const [name, limit] of Object.entries(pools ?? {})) {
    if (!Number.isInteger(limit) || limit < 1) throw new SchedulerError(`invalid limit for pool "${name}"`);
    limits.set(name, limit);
  }
  for (const job of jobs) {
    if (job.pool !== null && !limits.has(job.pool)) {
      throw new SchedulerError(`unknown pool "${job.pool}" for job "${job.name}"`);
    }
  }
  return limits;
}

class JobState {
  constructor(job) {
    this.job = job;
    this.status = 'pending'; // pending | running | succeeded | failed | skipped
    this.attempts = 0;
    this.readyAt = 0;
    this.start = null;
    this.end = null;
  }
}

/** Run the simulation. Throws SchedulerError / CycleError for invalid input. */
export function runSchedule(jobs, options = {}) {
  const concurrency = validateConcurrency(options.concurrency);
  const normalized = jobs.map(normalizeJob);
  const graph = buildGraph(normalized);
  const poolLimits = validatePools(options.pools, normalized);
  const poolInUse = new Map([...poolLimits.keys()].map((name) => [name, 0]));
  const poolPeak = new Map([...poolLimits.keys()].map((name) => [name, 0]));

  const states = new Map(normalized.map((j) => [j.name, new JobState(j)]));
  const queue = new EventQueue();
  const timeline = [];
  let running = 0;
  let now = 0;
  let makespan = 0;

  const log = (type, job, attempt) => {
    const entry = { time: now, type, job };
    if (attempt !== undefined) entry.attempt = attempt;
    timeline.push(entry);
  };

  const isReady = (state) => {
    if (state.status !== 'pending' || state.readyAt > now) return false;
    const { pool } = state.job;
    if (pool !== null && poolInUse.get(pool) >= poolLimits.get(pool)) return false;
    return graph.deps.get(state.job.name).every((dep) => states.get(dep).status === 'succeeded');
  };

  const skipDependents = (name) => {
    for (const dependent of transitiveDependents(graph, name)) {
      const s = states.get(dependent);
      if (s.status !== 'pending') continue;
      s.status = 'skipped';
      log('skip', dependent);
    }
  };

  const startAttempt = (state) => {
    state.status = 'running';
    state.attempts += 1;
    if (state.start === null) state.start = now;
    running += 1;
    const { pool } = state.job;
    if (pool !== null) {
      poolInUse.set(pool, poolInUse.get(pool) + 1);
      poolPeak.set(pool, Math.max(poolPeak.get(pool), poolInUse.get(pool)));
    }
    log('start', state.job.name, state.attempts);
    queue.push(now + state.job.duration, { kind: 'finish', name: state.job.name });
  };

  const finishAttempt = (state) => {
    running -= 1;
    const { job } = state;
    if (job.pool !== null) poolInUse.set(job.pool, poolInUse.get(job.pool) - 1);
    const attempt = state.attempts;
    state.end = now;
    makespan = Math.max(makespan, now);
    if (attempt > job.failures) {
      state.status = 'succeeded';
      log('success', job.name, attempt);
      return;
    }
    log('failure', job.name, attempt);
    if (attempt <= job.retries) {
      const delay = computeDelay(job.backoff, attempt);
      state.status = 'pending';
      state.readyAt = now + delay;
      log('retry', job.name, attempt + 1);
      queue.push(state.readyAt, { kind: 'wake', name: job.name });
      return;
    }
    state.status = 'failed';
    skipDependents(job.name);
  };

  const dispatch = () => {
    for (const name of graph.order) {
      if (running >= concurrency) return;
      const state = states.get(name);
      if (isReady(state)) startAttempt(state);
    }
  };

  for (;;) {
    for (const event of queue.popDue(now)) {
      if (event.payload.kind === 'finish') finishAttempt(states.get(event.payload.name));
    }
    dispatch();
    const next = queue.peekTime();
    if (next === undefined) break;
    now = Math.max(now, next);
  }

  for (const state of states.values()) {
    if (state.status === 'pending' || state.status === 'running') {
      throw new SchedulerError(`job "${state.job.name}" never finished`);
    }
  }

  return {
    makespan,
    concurrency,
    jobs: graph.order.map((name) => {
      const s = states.get(name);
      return { name, pool: s.job.pool, status: s.status, attempts: s.attempts, start: s.start, end: s.end };
    }),
    pools: Object.fromEntries([...poolLimits].map(([name, limit]) => [name, { limit, peak: poolPeak.get(name) }])),
    timeline,
  };
}

/** Count jobs per final status. */
export function summarize(result) {
  const counts = { succeeded: 0, failed: 0, skipped: 0 };
  for (const job of result.jobs) counts[job.status] += 1;
  return counts;
}
