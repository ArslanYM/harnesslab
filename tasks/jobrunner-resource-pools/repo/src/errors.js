// Error classes shared by the spec parser, the graph builder and the scheduler.

/** A problem in a job spec file. `line` is the 1-based line number, or null when unknown. */
export class JobSpecError extends Error {
  constructor(message, line = null) {
    super(line === null ? message : `line ${line}: ${message}`);
    this.name = 'JobSpecError';
    this.line = line;
  }
}

/** The dependency graph contains a cycle. `cycle` lists the job names, first name repeated at the end. */
export class CycleError extends Error {
  constructor(cycle) {
    super(`dependency cycle: ${cycle.join(' -> ')}`);
    this.name = 'CycleError';
    this.cycle = cycle;
  }
}

/** Invalid input handed to the graph builder or the scheduler programmatically. */
export class SchedulerError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SchedulerError';
  }
}
