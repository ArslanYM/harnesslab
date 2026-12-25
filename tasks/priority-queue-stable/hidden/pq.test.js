import test from 'node:test';
import assert from 'node:assert/strict';
import { PriorityQueue } from '../src/priority-queue.js';
import { createScheduler } from '../src/scheduler.js';

test('empty queue: size 0, pop and peek return undefined', () => {
  const q = new PriorityQueue();
  assert.equal(q.size, 0);
  assert.equal(q.pop(), undefined);
  assert.equal(q.peek(), undefined);
});

test('peek returns the next item without removing it; size tracks contents', () => {
  const q = new PriorityQueue();
  q.push('x', 5);
  q.push('y', -1);
  assert.equal(q.size, 2);
  assert.equal(q.peek(), 'y');
  assert.equal(q.size, 2);
  assert.equal(q.pop(), 'y');
  assert.equal(q.size, 1);
});

test('equal priorities come out FIFO', () => {
  const q = new PriorityQueue();
  for (const [item, p] of [['a', 2], ['b', 1], ['c', 2], ['d', 1], ['e', 2], ['f', 1]]) q.push(item, p);
  const out = [];
  while (q.size) out.push(q.pop());
  assert.deepEqual(out, ['b', 'd', 'f', 'a', 'c', 'e']);
});

test('stability holds across interleaved push and pop, many items', () => {
  const q = new PriorityQueue();
  const expected = [];
  for (let i = 0; i < 300; i++) q.push({ id: i, p: i % 3 }, i % 3);
  const first = q.pop();
  assert.deepEqual(first, { id: 0, p: 0 });
  for (let i = 300; i < 400; i++) q.push({ id: i, p: i % 3 }, i % 3);
  const out = [];
  while (q.size) out.push(q.pop());
  for (let p = 0; p < 3; p++) {
    for (let i = 0; i < 400; i++) if (i % 3 === p && i !== 0) expected.push({ id: i, p });
  }
  assert.deepEqual(out, expected);
});

test('falsy items are returned as-is', () => {
  const q = new PriorityQueue();
  q.push(0, 1);
  q.push(null, 0);
  assert.equal(q.pop(), null);
  assert.equal(q.pop(), 0);
});

test('scheduler runs by priority, ties in add order', () => {
  const s = createScheduler();
  const ran = [];
  const job = (name, priority) => ({ name, priority, run: () => ran.push(name) });
  s.addJob(job('low', 5));
  s.addJob(job('urgent', 0));
  s.addJob(job('mid-a', 2));
  s.addJob(job('mid-b', 2));
  assert.equal(s.pending, 4);
  assert.deepEqual(s.runAll(), ['urgent', 'mid-a', 'mid-b', 'low']);
  assert.deepEqual(ran, ['urgent', 'mid-a', 'mid-b', 'low']);
  assert.equal(s.pending, 0);
});

test('scheduler: missing priority defaults to 0; runNext returns null when empty', () => {
  const s = createScheduler();
  s.addJob({ name: 'later', priority: 1, run() {} });
  s.addJob({ name: 'nopri', run() {} });
  assert.equal(s.runNext(), 'nopri');
  assert.equal(s.runNext(), 'later');
  assert.equal(s.runNext(), null);
});

test('runAll also runs jobs added while running, by priority', () => {
  const s = createScheduler();
  s.addJob({ name: 'parent', priority: 1, run: () => {
    s.addJob({ name: 'child-late', priority: 9, run() {} });
    s.addJob({ name: 'child-now', priority: 1, run() {} });
  } });
  s.addJob({ name: 'sibling', priority: 3, run() {} });
  assert.deepEqual(s.runAll(), ['parent', 'child-now', 'sibling', 'child-late']);
});
