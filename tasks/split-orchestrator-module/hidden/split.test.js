import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as facade from '../src/orchestrator.js';
import * as errorsMod from '../src/orchestrator/errors.js';
import * as retryMod from '../src/orchestrator/retry.js';
import * as graphMod from '../src/orchestrator/graph.js';
import * as executorMod from '../src/orchestrator/executor.js';
import * as index from '../src/index.js';
import { createFakeClock } from '../src/fake-clock.js';
import { tasksFromConfig } from '../src/pipeline-config.js';
import { formatSummary } from '../src/summary.js';
import { peakConcurrency } from '../src/events.js';

const { GraphError, CycleError, TaskFailedError } = errorsMod;
const { DEFAULT_RETRY, normalizeRetry, backoffDelay, shouldRetry } = retryMod;
const { buildGraph, findCycle, topoSort, executionLevels, transitiveDependents } = graphMod;
const { orchestrate, realClock } = executorMod;

const work = (ms, value) => async ({ sleep }) => {
  await sleep(ms);
  return value;
};
const src = (rel) => readFile(new URL(`../src/${rel}`, import.meta.url), 'utf8');
const importSpecifiers = (code) => [...code.matchAll(/(?:import|export)\s[^;]*?from\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);

test('each new module exports its pieces', () => {
  assert.deepEqual(Object.keys(errorsMod).sort(), ['CycleError', 'GraphError', 'TaskFailedError']);
  for (const name of ['normalizeRetry', 'backoffDelay', 'shouldRetry']) assert.equal(typeof retryMod[name], 'function', name);
  assert.ok(Object.isFrozen(DEFAULT_RETRY));
  for (const name of ['buildGraph', 'findCycle', 'topoSort', 'executionLevels', 'transitiveDependents']) {
    assert.equal(typeof graphMod[name], 'function', name);
  }
  assert.equal(typeof orchestrate, 'function');
  assert.equal(typeof realClock.now, 'function');
  assert.equal(typeof realClock.sleep, 'function');
});

test('src/orchestrator.js re-exports the very same bindings', () => {
  const expected = {
    GraphError, CycleError, TaskFailedError,
    DEFAULT_RETRY, normalizeRetry, backoffDelay, shouldRetry,
    buildGraph, findCycle, topoSort, executionLevels, transitiveDependents,
    orchestrate, realClock,
  };
  assert.deepEqual(Object.keys(facade).sort(), Object.keys(expected).sort());
  for (const [name, value] of Object.entries(expected)) assert.equal(facade[name], value, name);
  assert.equal(index.GraphError, GraphError);
  assert.equal(index.orchestrate, orchestrate);
  assert.equal(index.buildGraph, buildGraph);
});

test('src/orchestrator.js only re-exports; new modules respect the layering', async () => {
  const facadeSrc = (await src('orchestrator.js')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(facadeSrc, /\bclass\s+\w+/);
  assert.doesNotMatch(facadeSrc, /\bfunction\b/);
  assert.doesNotMatch(facadeSrc, /=>/);
  const allowed = {
    'errors.js': [],
    'retry.js': ['./errors.js'],
    'graph.js': ['./errors.js', './retry.js'],
    'executor.js': ['./errors.js', './retry.js', './graph.js'],
  };
  for (const [file, ok] of Object.entries(allowed)) {
    const specs = importSpecifiers(await src(`orchestrator/${file}`));
    for (const s of specs) assert.ok(ok.includes(s), `${file} must not import ${s}`);
  }
});

test('error classes keep names, properties, messages and hierarchy', () => {
  const g = new GraphError('bad', 'x');
  assert.equal(g.name, 'GraphError');
  assert.equal(g.task, 'x');
  assert.equal(new GraphError('bad').task, null);
  const c = new CycleError(['a', 'b', 'a']);
  assert.ok(c instanceof GraphError);
  assert.equal(c.name, 'CycleError');
  assert.equal(c.task, 'a');
  assert.equal(c.message, 'cycle detected: a -> b -> a');
  const cause = new Error('disk full');
  const f1 = new TaskFailedError('t', 1, cause);
  assert.equal(f1.message, 'task "t" failed after 1 attempt: disk full');
  assert.equal(f1.cause, cause);
  assert.equal(new TaskFailedError('t', 3, cause).message, 'task "t" failed after 3 attempts: disk full');
});

test('retry helpers behave as before', () => {
  assert.equal(normalizeRetry(undefined, 't'), DEFAULT_RETRY);
  const p = normalizeRetry({ attempts: 4, delay: 10, maxDelay: 25 }, 't');
  assert.ok(Object.isFrozen(p));
  assert.deepEqual([1, 2, 3].map((a) => backoffDelay(p, a)), [10, 20, 25]);
  assert.equal(shouldRetry(p, new Error('x'), 3), true);
  assert.equal(shouldRetry(p, new Error('x'), 4), false);
  const picky = normalizeRetry({ attempts: 5, retryOn: (e) => e.code === 'EAGAIN' }, 't');
  assert.equal(shouldRetry(picky, Object.assign(new Error(), { code: 'EAGAIN' }), 1), true);
  assert.equal(shouldRetry(picky, new Error('fatal'), 1), false);
  const cases = [
    [{ attempts: 0 }, 'retry.attempts for task "t" must be a positive integer'],
    [{ delay: -1 }, 'retry.delay for task "t" must be a non-negative number'],
    [{ maxDelay: NaN }, 'retry.maxDelay for task "t" must be a non-negative number'],
    [{ factor: 0.5 }, 'retry.factor for task "t" must be a number >= 1'],
    [{ retryOn: 'yes' }, 'retry.retryOn for task "t" must be a function'],
    [5, 'retry for task "t" must be an object'],
  ];
  for (const [opts, message] of cases) {
    assert.throws(() => normalizeRetry(opts, 't'), (err) => err instanceof GraphError && err.message === message && err.task === 't');
  }
});

test('buildGraph validation errors are unchanged', () => {
  const run = () => {};
  const cases = [
    [[{ name: 'a', run }, { name: 'a', run }], 'duplicate task "a"', 'a'],
    [[{ name: 'a', run, deps: ['zzz'] }], 'task "a" depends on unknown task "zzz"', 'a'],
    [[{ name: 'a' }], 'task "a" must have a run function', 'a'],
    [[{ name: ' ', run }], 'task at index 0 must have a name', null],
    [[{ name: 'a', run }, null], 'task at index 1 must be an object', null],
    [[{ name: 'a', run, deps: 'b' }], 'deps of task "a" must be an array of names', 'a'],
    [[{ name: 'a', run, priority: 1.5 }], 'priority of task "a" must be an integer', 'a'],
  ];
  for (const [defs, message, task] of cases) {
    assert.throws(() => buildGraph(defs), (err) => err instanceof GraphError && err.message === message && err.task === task);
  }
  assert.throws(() => buildGraph('nope'), { message: 'tasks must be an array' });
  assert.throws(() => buildGraph([{ name: 'a', run, deps: ['a'] }]), (err) => err instanceof CycleError && err.cycle.join() === 'a,a');
});

test('graph helpers: priority topo order, levels, dependents, cycles', () => {
  const run = () => {};
  const graph = buildGraph([
    { name: 'a', run },
    { name: 'b', run, priority: 2 },
    { name: 'c', run, deps: ['a'] },
    { name: 'd', run, deps: ['b', 'c'], priority: 9 },
    { name: 'e', run, deps: ['a'], priority: 1 },
  ]);
  assert.deepEqual(graph.order, ['b', 'a', 'e', 'c', 'd']);
  assert.deepEqual(topoSort(graph), graph.order);
  assert.deepEqual(executionLevels(graph), [['a', 'b'], ['c', 'e'], ['d']]);
  assert.deepEqual(transitiveDependents(graph, 'a'), ['e', 'c', 'd']);
  assert.deepEqual(transitiveDependents(graph, 'd'), []);
  const tasks = new Map([
    ['x', { deps: ['y'] }],
    ['y', { deps: ['z'] }],
    ['z', { deps: ['y'] }],
  ]);
  assert.deepEqual(findCycle(tasks), ['y', 'z', 'y']);
  assert.equal(findCycle(new Map([['x', { deps: [] }]])), null);
});

test('orchestrate: priority, concurrency limit and retry backoff timing', async () => {
  const clock = createFakeClock();
  const flaky = async ({ sleep, attempt }) => {
    await sleep(4);
    if (attempt < 3) throw new Error(`boom ${attempt}`);
    return 'done';
  };
  const seen = [];
  const report = await orchestrate(
    [
      { name: 'a', run: work(10, 1) },
      { name: 'b', run: flaky, retry: { attempts: 3, delay: 5, factor: 3 } },
      { name: 'c', deps: ['a'], run: work(2, 3) },
      { name: 'd', priority: 5, run: work(1, 4) },
    ],
    { clock, concurrency: 2, onEvent: (e) => seen.push(e) },
  );
  assert.deepEqual(
    report.events.map((e) => [e.time, e.type, e.task, e.attempt, e.delay]),
    [
      [0, 'start', 'd', 1, undefined],
      [0, 'start', 'a', 1, undefined],
      [1, 'success', 'd', 1, undefined],
      [1, 'start', 'b', 1, undefined],
      [5, 'retry', 'b', 1, 5],
      [10, 'success', 'a', 1, undefined],
      [10, 'start', 'c', 1, undefined],
      [10, 'start', 'b', 2, undefined],
      [12, 'success', 'c', 1, undefined],
      [14, 'retry', 'b', 2, 15],
      [29, 'start', 'b', 3, undefined],
      [33, 'success', 'b', 3, undefined],
    ],
  );
  assert.equal(report.events.find((e) => e.type === 'retry').error, 'boom 1');
  assert.deepEqual(seen, report.events);
  assert.equal(report.duration, 33);
  assert.deepEqual(report.results, { d: 4, a: 1, c: 3, b: 'done' });
  assert.equal(peakConcurrency(report.events), 2);
});

test('orchestrate: dependency results are passed to dependents', async () => {
  const report = await orchestrate(
    [
      { name: 'x', run: work(1, 2) },
      { name: 'y', run: work(2, 3) },
      { name: 'sum', deps: ['x', 'y'], run: async ({ results }) => results.x + results.y },
    ],
    { clock: createFakeClock(100) },
  );
  assert.equal(report.results.sum, 5);
  assert.equal(report.duration, 2);
  assert.deepEqual(report.errors, {});
});

test('orchestrate: failFast rejects with the TaskFailedError after running tasks settle', async () => {
  const clock = createFakeClock();
  const events = [];
  const cause = new Error('fatal');
  await assert.rejects(
    orchestrate(
      [
        { name: 'slow', run: work(20, 's') },
        { name: 'bad', run: async ({ sleep }) => { await sleep(3); throw cause; }, retry: { attempts: 5, retryOn: () => false } },
        { name: 'later', run: work(1) },
        { name: 'child', deps: ['bad'], run: work(1) },
      ],
      { clock, concurrency: 2, onEvent: (e) => events.push(e) },
    ),
    (err) => err instanceof TaskFailedError && err.task === 'bad' && err.attempts === 1 && err.cause === cause &&
      err.message === 'task "bad" failed after 1 attempt: fatal',
  );
  assert.deepEqual(events.map((e) => [e.time, e.type, e.task]), [
    [0, 'start', 'slow'],
    [0, 'start', 'bad'],
    [3, 'failure', 'bad'],
    [20, 'success', 'slow'],
  ]);
});

test('orchestrate: failFast false skips dependents and reports errors', async () => {
  const clock = createFakeClock();
  const report = await orchestrate(
    [
      { name: 'a', run: work(10, 1) },
      { name: 'bad', run: async ({ sleep }) => { await sleep(3); throw new Error('disk full'); }, retry: { attempts: 2, delay: 1 } },
      { name: 'c', deps: ['bad'], run: work(2) },
      { name: 'd', deps: ['c'], run: work(2) },
      { name: 'e', deps: ['a'], run: work(2) },
    ],
    { clock, failFast: false },
  );
  assert.deepEqual(report.events.map((e) => [e.time, e.type, e.task]), [
    [0, 'start', 'a'], [0, 'start', 'bad'], [3, 'retry', 'bad'], [4, 'start', 'bad'], [7, 'failure', 'bad'],
    [7, 'skip', 'c'], [7, 'skip', 'd'], [10, 'success', 'a'], [10, 'start', 'e'], [12, 'success', 'e'],
  ]);
  assert.deepEqual(report.status, { bad: 'failed', c: 'skipped', d: 'skipped', a: 'succeeded', e: 'succeeded' });
  assert.ok(report.errors.bad instanceof TaskFailedError);
  assert.equal(report.errors.bad.attempts, 2);
  assert.equal(
    formatSummary(report),
    [
      'succeeded  a    (1 attempt)',
      'succeeded  e    (1 attempt)',
      'failed     bad  (2 attempts): disk full',
      'skipped    c',
      'skipped    d',
      '---',
      '2 succeeded, 1 failed, 2 skipped in 12ms',
    ].join('\n'),
  );
});

test('orchestrate: invalid options and graphs reject', async () => {
  for (const bad of [0, 2.5, -1, '2']) {
    await assert.rejects(orchestrate([], { concurrency: bad }), (err) =>
      err instanceof RangeError && err.message === `concurrency must be a positive integer or Infinity, got ${bad}`);
  }
  await assert.rejects(orchestrate([{ name: 'a', run: work(1), retry: { attempts: -2 } }]), (err) =>
    err instanceof GraphError && err.message === 'retry.attempts for task "a" must be a positive integer');
  const empty = await orchestrate([], { clock: createFakeClock() });
  assert.deepEqual(empty, { status: {}, results: {}, errors: {}, events: [], duration: 0 });
});

test('pipeline-config still builds working tasks and throws the shared GraphError', async () => {
  const calls = [];
  const actions = {
    download: async (args, ctx) => {
      calls.push(ctx.attempt);
      await ctx.sleep(2);
      if (ctx.attempt === 1) throw new Error('flaky');
      return args.url;
    },
  };
  const defs = tasksFromConfig({ defaults: { retry: { attempts: 2, delay: 3 } }, steps: [{ name: 'f', action: 'download', args: { url: 'u' } }] }, actions);
  const report = await orchestrate(defs, { clock: createFakeClock() });
  assert.deepEqual(calls, [1, 2]);
  assert.equal(report.results.f, 'u');
  assert.equal(report.duration, 7);
  assert.throws(() => tasksFromConfig({ steps: [{ name: 's', action: 'nope' }] }, actions), (err) =>
    err instanceof GraphError && err.message === 'step "s" uses unknown action "nope"');
});
