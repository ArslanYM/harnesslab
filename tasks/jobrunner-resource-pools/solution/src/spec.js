// Parser for the job spec text format.
//
//   # comments run to the end of the line
//   concurrency 2
//   job build  duration=30 retries=2 backoff=exp:10
//   job test   duration=20 after=build failures=1
//   job deploy duration=5  after=build,test
//
// Directives:
//   concurrency <n>          global limit on simultaneously running jobs (at most once per file)
//   pool <name> <limit>      a resource pool; at most <limit> jobs of the pool run at once
//   job <name> key=value...  a job; attributes:
//       duration=<int>       simulated run time of one attempt (required)
//       after=<a,b,...>      jobs that must succeed first
//       retries=<int>        extra attempts after a failure (default 0)
//       backoff=<policy>     delay before each retry (see backoff.js, default none)
//       failures=<int>       simulation: the first <int> attempts fail (default 0)
//       pool=<name>          the resource pool the job runs in (default none)
//
// parseSpec returns { jobs, concurrency, pools } where concurrency is null when not given and
// pools maps pool names to limits.
// Every problem is reported as a JobSpecError carrying the 1-based line number.

import { JobSpecError } from './errors.js';
import { parseBackoff } from './backoff.js';

const NAME = /^[A-Za-z][\w.-]*$/;
const INT = /^\d+$/;

const JOB_ATTRIBUTES = new Set(['duration', 'after', 'retries', 'backoff', 'failures', 'pool']);

function stripComment(line) {
  const hash = line.indexOf('#');
  return (hash === -1 ? line : line.slice(0, hash)).trim();
}

function parseCount(value, what, lineNo) {
  if (!INT.test(value)) throw new JobSpecError(`invalid ${what} "${value}"`, lineNo);
  return Number(value);
}

function parseAttributes(tokens, lineNo) {
  const attrs = new Map();
  for (const token of tokens) {
    const eq = token.indexOf('=');
    if (eq <= 0) throw new JobSpecError(`expected key=value, got "${token}"`, lineNo);
    const key = token.slice(0, eq);
    const value = token.slice(eq + 1);
    if (!JOB_ATTRIBUTES.has(key)) throw new JobSpecError(`unknown attribute "${key}"`, lineNo);
    if (attrs.has(key)) throw new JobSpecError(`duplicate attribute "${key}"`, lineNo);
    attrs.set(key, value);
  }
  return attrs;
}

function parseAfter(value, lineNo) {
  const names = value.split(',').map((s) => s.trim());
  for (const name of names) {
    if (!NAME.test(name)) throw new JobSpecError(`invalid dependency name "${name}"`, lineNo);
  }
  return names;
}

function parseJob(tokens, lineNo) {
  const name = tokens[0];
  if (name === undefined) throw new JobSpecError('job needs a name', lineNo);
  if (!NAME.test(name)) throw new JobSpecError(`invalid job name "${name}"`, lineNo);
  const attrs = parseAttributes(tokens.slice(1), lineNo);

  if (!attrs.has('duration')) throw new JobSpecError(`missing duration for job "${name}"`, lineNo);
  const job = {
    name,
    duration: parseCount(attrs.get('duration'), 'duration', lineNo),
    after: attrs.has('after') ? parseAfter(attrs.get('after'), lineNo) : [],
    retries: attrs.has('retries') ? parseCount(attrs.get('retries'), 'retries', lineNo) : 0,
    failures: attrs.has('failures') ? parseCount(attrs.get('failures'), 'failures', lineNo) : 0,
    backoff: undefined,
    pool: attrs.has('pool') ? attrs.get('pool') : null,
    line: lineNo,
  };
  try {
    job.backoff = parseBackoff(attrs.get('backoff'));
  } catch (err) {
    throw new JobSpecError(err.message, lineNo);
  }
  return job;
}

function parsePool(tokens, lineNo) {
  if (tokens.length !== 2) throw new JobSpecError('invalid pool declaration', lineNo);
  const [name, limit] = tokens;
  if (!NAME.test(name)) throw new JobSpecError(`invalid pool name "${name}"`, lineNo);
  if (!INT.test(limit) || Number(limit) < 1) throw new JobSpecError(`invalid pool limit "${limit}"`, lineNo);
  return { name, limit: Number(limit) };
}

/** Parse spec text into { jobs, concurrency, pools }. */
export function parseSpec(text) {
  const jobs = [];
  const names = new Map();
  let concurrency = null;
  let concurrencyLine = null;
  const pools = {};

  const lines = String(text).split(/\r?\n/);
  lines.forEach((raw, i) => {
    const lineNo = i + 1;
    const line = stripComment(raw);
    if (line === '') return;
    const [directive, ...rest] = line.split(/\s+/);

    switch (directive) {
      case 'job': {
        const job = parseJob(rest, lineNo);
        if (names.has(job.name)) throw new JobSpecError(`duplicate job "${job.name}"`, lineNo);
        names.set(job.name, job);
        jobs.push(job);
        break;
      }
      case 'concurrency': {
        if (concurrencyLine !== null) throw new JobSpecError('duplicate concurrency directive', lineNo);
        if (rest.length !== 1) throw new JobSpecError('concurrency takes exactly one value', lineNo);
        const n = parseCount(rest[0], 'concurrency', lineNo);
        if (n === 0) throw new JobSpecError('invalid concurrency "0"', lineNo);
        concurrency = n;
        concurrencyLine = lineNo;
        break;
      }
      case 'pool': {
        const pool = parsePool(rest, lineNo);
        if (Object.hasOwn(pools, pool.name)) throw new JobSpecError(`duplicate pool "${pool.name}"`, lineNo);
        pools[pool.name] = pool.limit;
        break;
      }
      default:
        throw new JobSpecError(`unknown directive "${directive}"`, lineNo);
    }
  });

  // Dependencies may point forward in the file, so check them once everything is known.
  for (const job of jobs) {
    for (const dep of job.after) {
      if (!names.has(dep)) throw new JobSpecError(`unknown dependency "${dep}"`, job.line);
    }
  }

  // Pools may also be declared after the jobs that use them.
  for (const job of jobs) {
    if (job.pool !== null && !Object.hasOwn(pools, job.pool)) {
      throw new JobSpecError(`unknown pool "${job.pool}"`, job.line);
    }
  }

  return { jobs, concurrency, pools };
}
