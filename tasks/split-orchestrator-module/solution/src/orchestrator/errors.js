// Error classes used across the orchestrator.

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
