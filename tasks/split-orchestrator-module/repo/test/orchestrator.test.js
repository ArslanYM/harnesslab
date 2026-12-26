import test from 'node:test';
import assert from 'node:assert/strict';
import { orchestrate, createFakeClock, CycleError, formatSummary } from '../src/index.js';

const work = (ms, value) => async ({ sleep }) => {
  await sleep(ms);
  return value;
};

test('runs tasks in dependency order on a fake clock', async () => {
  const clock = createFakeClock();
  const report = await orchestrate(
    [
      { name: 'fetch', run: work(10, 'zip') },
      { name: 'unpack', deps: ['fetch'], run: async ({ results, sleep }) => { await sleep(5); return `${results.fetch}!`; } },
      { name: 'lint', run: work(3, 'ok') },
    ],
    { clock, concurrency: 2 },
  );
  assert.deepEqual(report.status, { fetch: 'succeeded', lint: 'succeeded', unpack: 'succeeded' });
  assert.equal(report.results.unpack, 'zip!');
  assert.equal(report.duration, 15);
  assert.equal(formatSummary(report).split('\n').at(-1), '3 succeeded, 0 failed, 0 skipped in 15ms');
});

test('rejects cyclic graphs', async () => {
  await assert.rejects(
    orchestrate([
      { name: 'a', deps: ['b'], run: work(1) },
      { name: 'b', deps: ['a'], run: work(1) },
    ]),
    (err) => err instanceof CycleError && err.message === 'cycle detected: a -> b -> a',
  );
});
