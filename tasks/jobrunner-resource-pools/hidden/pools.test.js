import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSpec } from '../src/spec.js';
import { runSchedule } from '../src/scheduler.js';
import { formatReport } from '../src/report.js';
import { main } from '../src/cli.js';
import { JobSpecError, SchedulerError } from '../src/errors.js';

function specError(text, message) {
  assert.throws(() => parseSpec(text), (err) => err instanceof JobSpecError && err.message === message);
}

function runCli(argv, files) {
  let out = '';
  let err = '';
  const code = main(argv, {
    readFile: (p) => {
      if (!(p in files)) throw new Error(`no such file ${p}`);
      return files[p];
    },
    stdout: { write: (s) => { out += s; } },
    stderr: { write: (s) => { err += s; } },
  });
  return { code, out, err };
}

test('spec: pools may be declared after the jobs that use them; jobs default to pool null', () => {
  const spec = parseSpec(
    ['job a duration=1 pool=gpu', 'job b duration=1', '# pools', 'pool gpu 2  # two cards', 'pool db 1'].join('\n'),
  );
  assert.deepEqual(spec.pools, { gpu: 2, db: 1 });
  assert.deepEqual(spec.jobs.map((j) => j.pool), ['gpu', null]);
  assert.equal(spec.concurrency, null);
  assert.deepEqual(parseSpec('job x duration=1').pools, {});
});

test('spec: malformed pool declarations report the pool line', () => {
  specError('job a duration=1\npool db', 'line 2: invalid pool declaration');
  specError('pool db 1 2', 'line 1: invalid pool declaration');
  specError('pool 9db 1', 'line 1: invalid pool name "9db"');
  specError('\npool db 0', 'line 2: invalid pool limit "0"');
  specError('pool db many', 'line 1: invalid pool limit "many"');
  specError('pool db -1', 'line 1: invalid pool limit "-1"');
});

test('spec: duplicate pool is reported on the second declaration', () => {
  specError('pool db 1\njob a duration=1\npool db 2', 'line 3: duplicate pool "db"');
});

test('spec: a job using an undeclared pool is reported on the job line', () => {
  specError('pool db 1\njob a duration=1\njob b duration=1 pool=gpu', 'line 3: unknown pool "gpu"');
});

test('scheduler: a blocked pool does not hold back lower-priority jobs', () => {
  const jobs = [
    { name: 'a', duration: 10, pool: 'db' },
    { name: 'b', duration: 10, pool: 'db' },
    { name: 'c', duration: 4 },
    { name: 'd', duration: 3, pool: 'cpu' },
  ];
  const result = runSchedule(jobs, { concurrency: 3, pools: { db: 1, cpu: 1 } });
  assert.deepEqual(
    result.jobs.map((j) => [j.name, j.pool, j.start, j.end]),
    [['a', 'db', 0, 10], ['b', 'db', 10, 20], ['c', null, 0, 4], ['d', 'cpu', 0, 3]],
  );
  assert.equal(result.makespan, 20);
});

test('scheduler: the global concurrency limit still applies on top of pool limits', () => {
  const jobs = [
    { name: 'a', duration: 10, pool: 'p' },
    { name: 'b', duration: 10, pool: 'p' },
    { name: 'c', duration: 10, pool: 'p' },
    { name: 'd', duration: 10 },
  ];
  const result = runSchedule(jobs, { concurrency: 2, pools: { p: 5 } });
  assert.deepEqual(result.jobs.map((j) => j.start), [0, 0, 10, 10]);
  assert.deepEqual(result.pools, { p: { limit: 5, peak: 2 } });
});

test('scheduler: waiting for a retry releases the pool slot', () => {
  const jobs = [
    { name: 'a', duration: 10, pool: 'db', failures: 1, retries: 1, backoff: 'fixed:20' },
    { name: 'b', duration: 5, pool: 'db' },
  ];
  const result = runSchedule(jobs, { concurrency: 2, pools: { db: 1 } });
  const starts = result.timeline.filter((e) => e.type === 'start').map((e) => [e.time, e.job, e.attempt]);
  assert.deepEqual(starts, [[0, 'a', 1], [10, 'b', 1], [30, 'a', 2]]);
  assert.deepEqual(result.jobs.map((j) => [j.name, j.status, j.attempts, j.end]), [['a', 'succeeded', 2, 40], ['b', 'succeeded', 1, 15]]);
});

test('scheduler: result.pools records limit and peak for every configured pool', () => {
  const jobs = [
    { name: 'a', duration: 10, pool: 'db' },
    { name: 'b', duration: 10, pool: 'db' },
    { name: 'c', duration: 10, pool: 'db', after: ['a'] },
  ];
  const result = runSchedule(jobs, { concurrency: 4, pools: { db: 3, idle: 2 } });
  assert.deepEqual(result.pools, { db: { limit: 3, peak: 2 }, idle: { limit: 2, peak: 0 } });
});

test('scheduler: without pools the result has pools {} and pool null', () => {
  const result = runSchedule([{ name: 'a', duration: 3 }, { name: 'b', duration: 2, after: ['a'] }]);
  assert.deepEqual(result.pools, {});
  assert.deepEqual(result.jobs.map((j) => [j.name, j.pool, j.start, j.end]), [['a', null, 0, 3], ['b', null, 3, 5]]);
});

test('scheduler: invalid pool limits and unknown pools throw SchedulerError', () => {
  const jobs = [{ name: 'a', duration: 1, pool: 'db' }];
  for (const bad of [0, -1, 1.5, '2']) {
    assert.throws(
      () => runSchedule(jobs, { pools: { db: bad } }),
      (err) => err instanceof SchedulerError && err.message === 'invalid limit for pool "db"',
    );
  }
  assert.throws(
    () => runSchedule(jobs, { pools: { gpu: 1 } }),
    (err) => err instanceof SchedulerError && err.message === 'unknown pool "db" for job "a"',
  );
  assert.throws(
    () => runSchedule(jobs),
    (err) => err instanceof SchedulerError && err.message === 'unknown pool "db" for job "a"',
  );
});

test('report: POOL column and pool summary lines', () => {
  const result = runSchedule(
    [
      { name: 'migrate', duration: 10, pool: 'db' },
      { name: 'build', duration: 5 },
      { name: 'seed', duration: 4, pool: 'db', after: ['migrate'] },
    ],
    { concurrency: 2, pools: { db: 1, cache: 3 } },
  );
  assert.equal(
    formatReport(result),
    [
      'JOB      POOL  STATUS     ATTEMPTS  START  END',
      'migrate  db    succeeded  1         0      10',
      'build    -     succeeded  1         0      5',
      'seed     db    succeeded  1         10     14',
      'makespan: 14',
      'succeeded: 3, failed: 0, skipped: 0',
      'pool cache: limit 3, peak 0',
      'pool db: limit 1, peak 1',
      '',
    ].join('\n'),
  );
});

test('report: no POOL column when no job uses a pool, but configured pools are still listed', () => {
  const result = runSchedule([{ name: 'a', duration: 2 }], { pools: { zeta: 1, alpha: 2 } });
  assert.equal(
    formatReport(result),
    [
      'JOB  STATUS     ATTEMPTS  START  END',
      'a    succeeded  1         0      2',
      'makespan: 2',
      'succeeded: 1, failed: 0, skipped: 0',
      'pool alpha: limit 2, peak 0',
      'pool zeta: limit 1, peak 0',
      '',
    ].join('\n'),
  );
});

const SPEC = ['concurrency 4', 'pool db 1', 'job a duration=10 pool=db', 'job b duration=10 pool=db'].join('\n');

test('cli: --pool overrides a spec limit and may add new pools', () => {
  const r = runCli(['--pool', 'db=2', '--pool', 'gpu=1', 'jobs.txt'], { 'jobs.txt': SPEC });
  assert.equal(r.code, 0);
  assert.equal(r.err, '');
  assert.match(r.out, /^makespan: 10$/m);
  assert.match(r.out, /^pool db: limit 2, peak 2$/m);
  assert.match(r.out, /^pool gpu: limit 1, peak 0$/m);

  const plain = runCli(['jobs.txt'], { 'jobs.txt': SPEC });
  assert.equal(plain.code, 0);
  assert.match(plain.out, /^makespan: 20$/m);
  assert.match(plain.out, /^pool db: limit 1, peak 1$/m);
});

test('cli: --pool values are validated; spec pool errors exit 2', () => {
  for (const bad of ['db', 'db=0', 'db=x', '=3', '1db=2']) {
    const r = runCli(['--pool', bad, 'jobs.txt'], { 'jobs.txt': SPEC });
    assert.equal(r.code, 2, bad);
    assert.ok(r.err.startsWith(`error: invalid --pool value "${bad}"\n`), r.err);
    assert.equal(r.out, '');
  }
  const r = runCli(['jobs.txt'], { 'jobs.txt': 'job a duration=1\njob b duration=1 pool=gpu' });
  assert.equal(r.code, 2);
  assert.equal(r.err, 'error: line 2: unknown pool "gpu"\n');
});

test('cli: --format json includes pools', () => {
  const r = runCli(['--format', 'json', 'jobs.txt'], { 'jobs.txt': SPEC });
  const json = JSON.parse(r.out);
  assert.deepEqual(json.pools, { db: { limit: 1, peak: 1 } });
  assert.deepEqual(json.jobs.map((j) => j.pool), ['db', 'db']);
});
