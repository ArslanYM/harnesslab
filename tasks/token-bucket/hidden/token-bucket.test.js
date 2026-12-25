import test from 'node:test';
import assert from 'node:assert/strict';
import { TokenBucket } from '../src/token-bucket.js';
import { createHandler } from '../src/handler.js';

function clock(start = 10_000) {
  const c = { t: start, now: () => c.t };
  return c;
}

test('validates constructor arguments with RangeError', () => {
  const now = () => 0;
  assert.throws(() => new TokenBucket({ capacity: 0, refillPerSecond: 1, now }), RangeError);
  assert.throws(() => new TokenBucket({ capacity: -1, refillPerSecond: 1, now }), RangeError);
  assert.throws(() => new TokenBucket({ capacity: Infinity, refillPerSecond: 1, now }), RangeError);
  assert.throws(() => new TokenBucket({ capacity: 2, refillPerSecond: -1, now }), RangeError);
  assert.throws(() => new TokenBucket({ capacity: 2, refillPerSecond: NaN, now }), RangeError);
  assert.doesNotThrow(() => new TokenBucket({ capacity: 2, refillPerSecond: 0, now }));
});
test('starts full and refills fractionally over time', () => {
  const k = clock();
  const b = new TokenBucket({ capacity: 4, refillPerSecond: 4, now: k.now });
  assert.equal(b.available(), 4);
  assert.equal(b.tryRemove(4), true);
  assert.equal(b.available(), 0);
  k.t += 125;
  assert.equal(b.available(), 0.5);
  k.t += 125;
  assert.equal(b.available(), 1);
});
test('never exceeds capacity', () => {
  const k = clock();
  const b = new TokenBucket({ capacity: 3, refillPerSecond: 10, now: k.now });
  b.tryRemove(1);
  k.t += 60_000;
  assert.equal(b.available(), 3);
});
test('failed tryRemove removes nothing', () => {
  const k = clock();
  const b = new TokenBucket({ capacity: 3, refillPerSecond: 1, now: k.now });
  assert.equal(b.tryRemove(2), true);
  assert.equal(b.tryRemove(2), false);
  assert.equal(b.available(), 1);
  assert.equal(b.tryRemove(), true);
});
test('retryAfterMs is 0 when available and rounds up otherwise', () => {
  const k = clock();
  const b = new TokenBucket({ capacity: 2, refillPerSecond: 4, now: k.now });
  assert.equal(b.retryAfterMs(), 0);
  b.tryRemove(2);
  assert.equal(b.retryAfterMs(), 250);
  assert.equal(b.retryAfterMs(2), 500);
  k.t += 125;
  assert.equal(b.retryAfterMs(), 125);
  const slow = new TokenBucket({ capacity: 1, refillPerSecond: 3, now: k.now });
  slow.tryRemove();
  assert.equal(slow.retryAfterMs(), 334);
});
test('handler rejects with 429 when bucket is empty and does not call route', async () => {
  const k = clock();
  let calls = 0;
  const routes = { 'GET /x': async () => { calls++; return 'ok'; } };
  const limiter = new TokenBucket({ capacity: 2, refillPerSecond: 4, now: k.now });
  const handle = createHandler({ routes, limiter });
  assert.deepEqual(await handle({ method: 'GET', path: '/x' }), { status: 200, body: 'ok' });
  assert.deepEqual(await handle({ method: 'GET', path: '/x' }), { status: 200, body: 'ok' });
  assert.deepEqual(await handle({ method: 'GET', path: '/x' }), {
    status: 429,
    body: { error: 'rate_limited', retryAfterMs: 250 },
  });
  assert.equal(calls, 2);
  k.t += 250;
  assert.deepEqual(await handle({ method: 'GET', path: '/x' }), { status: 200, body: 'ok' });
});
test('limiter is consulted before routing (unknown paths consume tokens)', async () => {
  const k = clock();
  const limiter = new TokenBucket({ capacity: 1, refillPerSecond: 1, now: k.now });
  const handle = createHandler({ routes: {}, limiter });
  assert.equal((await handle({ method: 'GET', path: '/nope' })).status, 404);
  const r = await handle({ method: 'GET', path: '/nope' });
  assert.deepEqual(r, { status: 429, body: { error: 'rate_limited', retryAfterMs: 1000 } });
});
test('handler works with any limiter object and without one', async () => {
  const routes = { 'GET /x': async () => 'ok' };
  const fake = { tryRemove: n => (assert.equal(n, 1), false), retryAfterMs: () => 42 };
  const limited = createHandler({ routes, limiter: fake });
  assert.deepEqual(await limited({ method: 'GET', path: '/x' }), {
    status: 429,
    body: { error: 'rate_limited', retryAfterMs: 42 },
  });
  const open = createHandler({ routes });
  for (let i = 0; i < 5; i++) {
    assert.deepEqual(await open({ method: 'GET', path: '/x' }), { status: 200, body: 'ok' });
  }
});
