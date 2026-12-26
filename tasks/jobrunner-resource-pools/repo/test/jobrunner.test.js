import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSpec } from '../src/spec.js';
import { runSchedule } from '../src/scheduler.js';
import { formatReport } from '../src/report.js';

test('runs a small graph and reports it', () => {
  const { jobs, concurrency } = parseSpec(
    ['concurrency 2', 'job build duration=30', 'job lint duration=5', 'job test duration=20 after=build'].join('\n'),
  );
  const result = runSchedule(jobs, { concurrency });
  assert.equal(result.makespan, 50);
  assert.equal(
    formatReport(result),
    [
      'JOB    STATUS     ATTEMPTS  START  END',
      'build  succeeded  1         0      30',
      'lint   succeeded  1         0      5',
      'test   succeeded  1         30     50',
      'makespan: 50',
      'succeeded: 3, failed: 0, skipped: 0',
      '',
    ].join('\n'),
  );
});

test('parses pool declarations and job pools', () => {
  const spec = parseSpec(['pool db 1', 'job migrate duration=10 pool=db', 'job build duration=5'].join('\n'));
  assert.deepEqual(spec.pools, { db: 1 });
  assert.equal(spec.jobs[0].pool, 'db');
  assert.equal(spec.jobs[1].pool, null);
});

test('a pool limits how many of its jobs run at once', () => {
  const jobs = [
    { name: 'a', duration: 10, pool: 'db' },
    { name: 'b', duration: 10, pool: 'db' },
  ];
  const result = runSchedule(jobs, { concurrency: 4, pools: { db: 1 } });
  assert.deepEqual(result.jobs.map((j) => [j.name, j.start, j.end]), [['a', 0, 10], ['b', 10, 20]]);
});
