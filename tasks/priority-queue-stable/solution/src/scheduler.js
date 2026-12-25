// Job scheduler. Jobs are { name, priority, run }.
// Lower priority numbers run first; equal priorities run in the order added.
import { PriorityQueue } from './priority-queue.js';

function validateJob(job) {
  if (!job || typeof job.name !== 'string' || job.name === '') {
    throw new TypeError('job.name must be a non-empty string');
  }
  if (typeof job.run !== 'function') {
    throw new TypeError('job.run must be a function');
  }
}

export function createScheduler() {
  const queue = new PriorityQueue();
  return {
    addJob(job) {
      validateJob(job);
      queue.push(job, job.priority ?? 0);
    },
    get pending() {
      return queue.size;
    },
    runNext() {
      const job = queue.pop();
      if (!job) return null;
      job.run();
      return job.name;
    },
    runAll() {
      const names = [];
      while (queue.size > 0) {
        const job = queue.pop();
        job.run();
        names.push(job.name);
      }
      return names;
    },
  };
}
