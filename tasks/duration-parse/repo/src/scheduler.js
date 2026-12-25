import { parseDuration } from './duration.js';

// Decides whether a job is due. `now` is injected so callers (and tests) can
// control the clock.
export function isDue(job, now) {
  if (job.lastRunAt == null) return true;
  return now() - job.lastRunAt >= parseDuration(job.every);
}

export function nextRunAt(job) {
  return job.lastRunAt == null ? null : job.lastRunAt + parseDuration(job.every);
}
