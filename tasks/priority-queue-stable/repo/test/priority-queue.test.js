import test from 'node:test';
import assert from 'node:assert/strict';
import { PriorityQueue } from '../src/priority-queue.js';
import { createScheduler } from '../src/scheduler.js';

test('pops lowest priority first', () => {
  const q = new PriorityQueue();
  q.push('b', 2);
  q.push('a', 1);
  q.push('c', 3);
  assert.equal(q.pop(), 'a');
  assert.equal(q.pop(), 'b');
  assert.equal(q.pop(), 'c');
});

test('scheduler still runs a single job', () => {
  const s = createScheduler();
  let ran = false;
  s.addJob({ name: 'one', priority: 1, run: () => { ran = true; } });
  assert.deepEqual(s.runAll(), ['one']);
  assert.equal(ran, true);
});
