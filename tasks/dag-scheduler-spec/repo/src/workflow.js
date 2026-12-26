// Load a workflow description into a Dag.
//
//   {
//     name: 'release',
//     jobs: {
//       build:   { duration: 30, priority: 1 },
//       test:    { duration: 20, needs: ['build'] },
//       package: { duration: 10, needs: ['build'] },
//       publish: { duration: 5,  needs: ['test', 'package'] },
//     },
//   }
//
// Jobs are added in the order their keys appear, then the `needs` edges in the same order.
// Any problem is reported as a WorkflowError naming the job; the original error is kept as `cause`.

import { Dag, DagError } from './dag.js';

export class WorkflowError extends Error {
  constructor(job, message, cause) {
    super(job === null ? message : `job "${job}": ${message}`, cause ? { cause } : undefined);
    this.name = 'WorkflowError';
    this.job = job;
  }
}

const JOB_KEYS = new Set(['duration', 'priority', 'needs', 'description']);

function checkJob(name, job) {
  if (job === null || typeof job !== 'object' || Array.isArray(job)) {
    throw new WorkflowError(name, 'definition must be an object');
  }
  for (const key of Object.keys(job)) {
    if (!JOB_KEYS.has(key)) throw new WorkflowError(name, `unknown key "${key}"`);
  }
  if (job.needs !== undefined && (!Array.isArray(job.needs) || job.needs.some((n) => typeof n !== 'string'))) {
    throw new WorkflowError(name, 'needs must be an array of job names');
  }
}

/** Build a Dag from a workflow object. */
export function loadWorkflow(workflow) {
  if (workflow === null || typeof workflow !== 'object') throw new WorkflowError(null, 'workflow must be an object');
  const jobs = workflow.jobs;
  if (jobs === null || typeof jobs !== 'object' || Array.isArray(jobs)) {
    throw new WorkflowError(null, 'workflow.jobs must be an object');
  }
  const dag = new Dag();
  const entries = Object.entries(jobs);
  for (const [name, job] of entries) {
    checkJob(name, job);
    try {
      dag.addNode(name, { duration: job.duration ?? 0, priority: job.priority ?? 0 });
    } catch (err) {
      throw new WorkflowError(name, err.message, err);
    }
  }
  for (const [name, job] of entries) {
    for (const need of job.needs ?? []) {
      try {
        dag.addEdge(need, name);
      } catch (err) {
        if (err instanceof DagError && err.code === 'UNKNOWN_NODE') {
          throw new WorkflowError(name, `needs unknown job "${need}"`, err);
        }
        throw new WorkflowError(name, err.message, err);
      }
    }
  }
  return dag;
}

/** The inverse of loadWorkflow (minus descriptions). */
export function dumpWorkflow(dag, name = 'workflow') {
  const jobs = {};
  for (const id of dag.nodes()) {
    const { duration, priority } = dag.node(id);
    const job = { duration };
    if (priority !== 0) job.priority = priority;
    const needs = dag.predecessors(id);
    if (needs.length) job.needs = needs;
    jobs[id] = job;
  }
  return { name, jobs };
}
