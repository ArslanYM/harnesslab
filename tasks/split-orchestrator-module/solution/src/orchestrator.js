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

//
// The implementation lives in src/orchestrator/; this module is the stable public entry point.

export { GraphError, CycleError, TaskFailedError } from './orchestrator/errors.js';
export { DEFAULT_RETRY, normalizeRetry, backoffDelay, shouldRetry } from './orchestrator/retry.js';
export { buildGraph, findCycle, topoSort, executionLevels, transitiveDependents } from './orchestrator/graph.js';
export { realClock, orchestrate } from './orchestrator/executor.js';
