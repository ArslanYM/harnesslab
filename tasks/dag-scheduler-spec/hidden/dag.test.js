import test from 'node:test';
import assert from 'node:assert/strict';
import { Dag, DagError, CycleError } from '../src/dag.js';
import { loadWorkflow, WorkflowError } from '../src/workflow.js';
import { planTargets } from '../src/plan.js';
import { renderPlan, renderGantt } from '../src/render.js';

const RELEASE = {
  jobs: {
    build: { duration: 4, priority: 1 },
    docs: { duration: 2 },
    test: { duration: 3, needs: ['build'] },
    pkg: { duration: 2, needs: ['build'], priority: 2 },
    publish: { duration: 1, needs: ['test', 'pkg', 'docs'] },
    lint: { duration: 1 },
  },
};

const slotsOf = (s) => s.slots.map((x) => [x.id, x.worker, x.start, x.end]);
const isDagError = (code, message) => (err) => err instanceof DagError && err.name === 'DagError' && err.code === code && err.message === message;

test('error classes', () => {
  const e = new DagError('UNKNOWN_NODE', 'unknown node "x"');
  assert.ok(e instanceof Error);
  assert.equal(e.name, 'DagError');
  assert.equal(e.code, 'UNKNOWN_NODE');
  assert.equal(e.message, 'unknown node "x"');
  const c = new CycleError(['a', 'b', 'a']);
  assert.ok(c instanceof DagError);
  assert.equal(c.name, 'CycleError');
  assert.equal(c.code, 'CYCLE');
  assert.deepEqual(c.cycle, ['a', 'b', 'a']);
  assert.equal(c.message, 'cycle: a -> b -> a');
});

test('addNode validation, defaults, chaining and accessors', () => {
  const dag = new Dag();
  assert.equal(dag.size, 0);
  assert.equal(dag.addNode('a'), dag);
  dag.addNode('b', { duration: 2.5, priority: -1 });
  assert.equal(dag.size, 2);
  assert.deepEqual(dag.node('a'), { id: 'a', duration: 0, priority: 0 });
  assert.deepEqual(dag.node('b'), { id: 'b', duration: 2.5, priority: -1 });
  assert.equal(dag.hasNode('a'), true);
  assert.equal(dag.hasNode('zz'), false);
  const names = dag.nodes();
  names.push('mutated');
  assert.deepEqual(dag.nodes(), ['a', 'b']);
  for (const bad of ['', 5, null, undefined]) {
    assert.throws(() => dag.addNode(bad), (err) => err instanceof TypeError && err.message === 'node id must be a non-empty string');
  }
  assert.throws(() => dag.addNode('a'), isDagError('DUPLICATE_NODE', 'duplicate node "a"'));
  for (const bad of [-1, Infinity, NaN, '3']) {
    assert.throws(() => dag.addNode('c', { duration: bad }), (err) => err instanceof TypeError && err.message === 'invalid duration for node "c"');
  }
  assert.throws(() => dag.addNode('c', { priority: 0.5 }), (err) => err instanceof TypeError && err.message === 'invalid priority for node "c"');
  assert.equal(dag.hasNode('c'), false);
});

test('unknown ids raise UNKNOWN_NODE everywhere', () => {
  const dag = new Dag().addNode('a');
  const calls = [
    () => dag.node('x'),
    () => dag.successors('x'),
    () => dag.predecessors('x'),
    () => dag.addEdge('x', 'a'),
    () => dag.removeNode('x'),
    () => dag.ancestors('x'),
    () => dag.descendants('x'),
    () => dag.subgraph(['a', 'x']),
  ];
  for (const call of calls) assert.throws(call, isDagError('UNKNOWN_NODE', 'unknown node "x"'));
  assert.throws(() => dag.addEdge('y', 'x'), isDagError('UNKNOWN_NODE', 'unknown node "y"'));
  assert.throws(() => dag.addEdge('a', 'x'), isDagError('UNKNOWN_NODE', 'unknown node "x"'));
});

test('addEdge: self loops, duplicates and neighbour order', () => {
  const dag = new Dag().addNode('a').addNode('b').addNode('c');
  assert.throws(() => dag.addEdge('a', 'a'), isDagError('SELF_LOOP', 'self loop on "a"'));
  assert.equal(dag.addEdge('a', 'c'), dag);
  dag.addEdge('b', 'c').addEdge('a', 'b').addEdge('a', 'c');
  assert.deepEqual(dag.successors('a'), ['c', 'b']);
  assert.deepEqual(dag.predecessors('c'), ['a', 'b']);
  const succ = dag.successors('a');
  succ.pop();
  assert.deepEqual(dag.successors('a'), ['c', 'b']);
});

test('addEdge: cycle reported along the shortest path, graph unchanged', () => {
  const g = new Dag();
  for (const n of 'abcde') g.addNode(n);
  g.addEdge('a', 'b').addEdge('b', 'c').addEdge('a', 'd').addEdge('d', 'c').addEdge('c', 'e');
  assert.throws(() => g.addEdge('e', 'a'), (err) =>
    err instanceof CycleError && err.code === 'CYCLE' && err.message === 'cycle: e -> a -> b -> c -> e' && err.cycle.join() === 'e,a,b,c,e');
  assert.throws(() => g.addEdge('c', 'a'), (err) => err instanceof CycleError && err.cycle.join() === 'c,a,b,c');
  assert.deepEqual(g.successors('e'), []);
  assert.deepEqual(g.predecessors('a'), []);
  // the shortest path wins even when another path starts with an earlier edge
  const h = new Dag();
  for (const n of ['s', 'x', 'y', 'z', 't']) h.addNode(n);
  h.addEdge('s', 'x').addEdge('x', 'y').addEdge('y', 't').addEdge('s', 'z').addEdge('z', 't');
  assert.throws(() => h.addEdge('t', 's'), (err) => err instanceof CycleError && err.cycle.join() === 't,s,z,t');
});

test('topoOrder uses priority, then insertion order', () => {
  const dag = loadWorkflow(RELEASE);
  assert.deepEqual(dag.topoOrder(), ['build', 'pkg', 'docs', 'test', 'publish', 'lint']);
  const d2 = new Dag().addNode('x').addNode('y', { priority: 3 }).addNode('z', { priority: 3 });
  assert.deepEqual(d2.topoOrder(), ['y', 'z', 'x']);
  assert.deepEqual(new Dag().topoOrder(), []);
});

test('levels', () => {
  assert.deepEqual(loadWorkflow(RELEASE).levels(), [['build', 'docs', 'lint'], ['test', 'pkg'], ['publish']]);
  const dag = new Dag();
  for (const n of ['late', 'a', 'b']) dag.addNode(n);
  dag.addEdge('a', 'b').addEdge('b', 'late').addEdge('a', 'late');
  assert.deepEqual(dag.levels(), [['a'], ['b'], ['late']]);
  assert.deepEqual(new Dag().levels(), []);
});

test('ancestors and descendants are in topological order', () => {
  const dag = loadWorkflow(RELEASE);
  assert.deepEqual(dag.ancestors('publish'), ['build', 'pkg', 'docs', 'test']);
  assert.deepEqual(dag.descendants('build'), ['pkg', 'test', 'publish']);
  assert.deepEqual(dag.ancestors('lint'), []);
  assert.deepEqual(dag.descendants('publish'), []);
});

test('removeNode drops the node and its edges', () => {
  const dag = loadWorkflow(RELEASE);
  assert.equal(dag.removeNode('pkg'), dag);
  assert.equal(dag.hasNode('pkg'), false);
  assert.equal(dag.size, 5);
  assert.deepEqual(dag.successors('build'), ['test']);
  assert.deepEqual(dag.predecessors('publish'), ['test', 'docs']);
  assert.deepEqual(dag.nodes(), ['build', 'docs', 'test', 'publish', 'lint']);
  dag.addNode('pkg', { priority: 9 });
  assert.deepEqual(dag.nodes(), ['build', 'docs', 'test', 'publish', 'lint', 'pkg']);
  assert.deepEqual(dag.topoOrder(), ['pkg', 'build', 'docs', 'test', 'publish', 'lint']);
});

test('criticalPath: longest chain with stated tie-breaks', () => {
  assert.deepEqual(loadWorkflow(RELEASE).criticalPath(), { length: 8, path: ['build', 'test', 'publish'] });
  assert.deepEqual(new Dag().criticalPath(), { length: 0, path: [] });
  const dag = new Dag()
    .addNode('p', { duration: 2 })
    .addNode('q', { duration: 2 })
    .addNode('end', { duration: 1 })
    .addNode('solo', { duration: 3 });
  dag.addEdge('q', 'end').addEdge('p', 'end');
  assert.deepEqual(dag.criticalPath(), { length: 3, path: ['p', 'end'] });
  const zero = new Dag().addNode('a').addNode('b');
  assert.deepEqual(zero.criticalPath(), { length: 0, path: ['a'] });
});

test('subgraph keeps targets plus ancestors, attributes and edge order', () => {
  const dag = new Dag();
  dag.addNode('c', { duration: 5, priority: 2 }).addNode('a').addNode('b', { duration: 1 }).addNode('x');
  dag.addEdge('b', 'c').addEdge('a', 'c').addEdge('x', 'b');
  const sub = dag.subgraph(['c']);
  assert.ok(sub instanceof Dag);
  assert.notEqual(sub, dag);
  assert.deepEqual(sub.nodes(), ['c', 'a', 'b', 'x']);
  assert.deepEqual(sub.predecessors('c'), ['b', 'a']);
  assert.deepEqual(sub.node('c'), { id: 'c', duration: 5, priority: 2 });
  const sub2 = dag.subgraph(['b', 'a']);
  assert.deepEqual(sub2.nodes(), ['a', 'b', 'x']);
  assert.deepEqual(sub2.successors('x'), ['b']);
  assert.equal(dag.subgraph([]).size, 0);
  sub.removeNode('x');
  assert.equal(dag.hasNode('x'), true);
});

test('schedule: workers, priorities and lowest free worker', () => {
  const dag = loadWorkflow(RELEASE);
  assert.deepEqual(dag.schedule(), dag.schedule({ workers: 1 }));
  const one = dag.schedule({ workers: 1 });
  assert.equal(one.makespan, 13);
  assert.deepEqual(slotsOf(one), [['build', 0, 0, 4], ['pkg', 0, 4, 6], ['docs', 0, 6, 8], ['test', 0, 8, 11], ['publish', 0, 11, 12], ['lint', 0, 12, 13]]);
  const two = dag.schedule({ workers: 2 });
  assert.equal(two.makespan, 8);
  assert.deepEqual(slotsOf(two), [['build', 0, 0, 4], ['docs', 1, 0, 2], ['lint', 1, 2, 3], ['pkg', 0, 4, 6], ['test', 1, 4, 7], ['publish', 0, 7, 8]]);
  const three = dag.schedule({ workers: 3 });
  assert.deepEqual(slotsOf(three), [['build', 0, 0, 4], ['docs', 1, 0, 2], ['lint', 2, 0, 1], ['pkg', 0, 4, 6], ['test', 1, 4, 7], ['publish', 0, 7, 8]]);
  assert.deepEqual(new Dag().schedule({ workers: 4 }), { makespan: 0, slots: [] });
  for (const bad of [0, -1, 1.5, '2']) {
    assert.throws(() => dag.schedule({ workers: bad }), (err) => err instanceof RangeError && err.message === 'workers must be a positive integer');
  }
});

test('schedule: zero-duration jobs finish instantly and free their worker', () => {
  const z = new Dag().addNode('a').addNode('b', { duration: 3 }).addNode('c', { duration: 2 }).addNode('d', { duration: 1, priority: 5 });
  z.addEdge('a', 'c').addEdge('c', 'd');
  assert.deepEqual(slotsOf(z.schedule({ workers: 1 })), [['a', 0, 0, 0], ['b', 0, 0, 3], ['c', 0, 3, 5], ['d', 0, 5, 6]]);
  const two = z.schedule({ workers: 2 });
  assert.deepEqual(slotsOf(two), [['a', 0, 0, 0], ['b', 1, 0, 3], ['c', 0, 0, 2], ['d', 0, 2, 3]]);
  assert.equal(two.makespan, 3);
  const only = new Dag().addNode('x');
  assert.deepEqual(only.schedule(), { makespan: 0, slots: [{ id: 'x', worker: 0, start: 0, end: 0 }] });
});

test('integration: workflow errors, plan and rendering', () => {
  assert.throws(
    () => loadWorkflow({ jobs: { a: { needs: ['b'] }, b: { needs: ['a'] } } }),
    (err) => err instanceof WorkflowError && err.message === 'job "b": cycle: a -> b -> a' && err.cause instanceof CycleError,
  );
  assert.throws(() => loadWorkflow({ jobs: { a: { needs: ['nope'] } } }), { message: 'job "a": needs unknown job "nope"' });
  assert.throws(() => loadWorkflow({ jobs: { a: { duration: -2 } } }), { message: 'job "a": invalid duration for node "a"' });
  const plan = planTargets(loadWorkflow(RELEASE), ['publish'], { workers: 2 });
  assert.equal(
    renderPlan(plan, 2),
    [
      'targets: publish',
      'jobs: 5',
      'level 0: build, docs',
      'level 1: test, pkg',
      'level 2: publish',
      'critical path: build -> test -> publish (8)',
      'makespan: 8 on 2 workers',
      'utilization: 75.0%',
      '  w0 busy 7',
      '  w1 busy 5',
      'zero slack: build, test, publish',
    ].join('\n'),
  );
  assert.equal(renderGantt(plan.schedule, 2), 'w0 |bbbbpp.p\nw1 |dd..ttt.');
});
