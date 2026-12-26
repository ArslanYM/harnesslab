import test from 'node:test';
import assert from 'node:assert/strict';
import { Dag, CycleError } from '../src/dag.js';
import { loadWorkflow } from '../src/workflow.js';

test('topological order respects edges', () => {
  const dag = new Dag().addNode('a').addNode('b').addNode('c');
  dag.addEdge('c', 'a');
  assert.deepEqual(dag.topoOrder(), ['b', 'c', 'a']);
});

test('an edge that would close a cycle is rejected', () => {
  const dag = new Dag().addNode('a').addNode('b');
  dag.addEdge('a', 'b');
  assert.throws(() => dag.addEdge('b', 'a'), (err) => err instanceof CycleError && err.message === 'cycle: b -> a -> b');
});

test('schedules a workflow on two workers', () => {
  const dag = loadWorkflow({
    jobs: {
      build: { duration: 4 },
      docs: { duration: 2 },
      test: { duration: 3, needs: ['build'] },
    },
  });
  const { makespan, slots } = dag.schedule({ workers: 2 });
  assert.equal(makespan, 7);
  assert.deepEqual(slots, [
    { id: 'build', worker: 0, start: 0, end: 4 },
    { id: 'docs', worker: 1, start: 0, end: 2 },
    { id: 'test', worker: 0, start: 4, end: 7 },
  ]);
});
