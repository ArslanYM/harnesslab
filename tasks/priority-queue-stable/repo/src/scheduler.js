// Job scheduler. Jobs are { name, priority, run }.
// TODO: jobs currently run in the order they were added; priority is ignored.

function validateJob(job) {
  if (!job || typeof job.name !== 'string' || job.name === '') {
    throw new TypeError('job.name must be a non-empty string');
  }
  if (typeof job.run !== 'function') {
    throw new TypeError('job.run must be a function');
  }
}

export function createScheduler() {
  const jobs = [];
  return {
    addJob(job) {
      validateJob(job);
      jobs.push(job);
    },
    get pending() {
      return jobs.length;
    },
    runNext() {
      const job = jobs.shift();
      if (!job) return null;
      job.run();
      return job.name;
    },
    runAll() {
      const batch = jobs.splice(0);
      return batch.map(job => {
        job.run();
        return job.name;
      });
    },
  };
}
