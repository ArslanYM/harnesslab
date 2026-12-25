import test from 'node:test';
import assert from 'node:assert/strict';
import { retry, computeDelay } from '../src/retry.js';
import { fetchJson } from '../src/client.js';

function recorder() {
  const delays = [];
  return { delays, sleep: async ms => { delays.push(ms); } };
}

test('computeDelay doubles from baseDelay and is capped at maxDelay', () => {
  assert.deepEqual(
    [1, 2, 3, 4, 5, 6].map(n => computeDelay(n, 100, 1000)),
    [100, 200, 400, 800, 1000, 1000],
  );
  assert.equal(computeDelay(1, 250, 2000), 250);
});

test('calls fn at most retries + 1 times', async () => {
  const { sleep } = recorder();
  let calls = 0;
  await assert.rejects(retry(async () => { calls++; throw new Error('x'); }, { retries: 2, sleep }));
  assert.equal(calls, 3);
});

test('sleeps the capped delays between attempts and never after the last failure', async () => {
  const { delays, sleep } = recorder();
  await assert.rejects(
    retry(async () => { throw new Error('x'); }, { retries: 5, baseDelay: 100, maxDelay: 500, sleep }),
  );
  assert.deepEqual(delays, [100, 200, 400, 500, 500]);
});

test('uses default options: 3 retries, base 100, max 2000', async () => {
  const { delays, sleep } = recorder();
  let calls = 0;
  await assert.rejects(retry(async () => { calls++; throw new Error('x'); }, { sleep }));
  assert.equal(calls, 4);
  assert.deepEqual(delays, [100, 200, 400]);
});

test('rejects with the original error object after the final attempt', async () => {
  const { sleep } = recorder();
  const errors = [];
  let thrown;
  try {
    await retry(async attempt => {
      const e = new Error(`fail ${attempt}`);
      errors.push(e);
      throw e;
    }, { retries: 1, sleep });
  } catch (e) {
    thrown = e;
  }
  assert.equal(errors.length, 2);
  assert.equal(thrown, errors[1]);
});

test('passes the 1-based attempt number and returns the success value', async () => {
  const { delays, sleep } = recorder();
  const seen = [];
  const result = await retry(async attempt => {
    seen.push(attempt);
    if (attempt < 3) throw new Error('flaky');
    return { ok: attempt };
  }, { sleep });
  assert.deepEqual(result, { ok: 3 });
  assert.deepEqual(seen, [1, 2, 3]);
  assert.deepEqual(delays, [100, 200]);
});

test('shouldRetry returning false rethrows the original error without sleeping', async () => {
  const { delays, sleep } = recorder();
  const fatal = new Error('fatal');
  let calls = 0;
  await assert.rejects(
    retry(async () => { calls++; throw fatal; }, { sleep, shouldRetry: () => false }),
    err => err === fatal,
  );
  assert.equal(calls, 1);
  assert.deepEqual(delays, []);
});

test('fetchJson surfaces a 404 unchanged after one call', async () => {
  const { delays, sleep } = recorder();
  const notFound = Object.assign(new Error('Not Found'), { status: 404 });
  let calls = 0;
  await assert.rejects(fetchJson(async () => { calls++; throw notFound; }, { sleep }), err => err === notFound);
  assert.equal(calls, 1);
  assert.deepEqual(delays, []);
});

test('fetchJson retries 5xx errors and rethrows the last one', async () => {
  const { delays, sleep } = recorder();
  let calls = 0;
  let last;
  await assert.rejects(
    fetchJson(async () => {
      calls++;
      last = Object.assign(new Error('Bad Gateway'), { status: 502 });
      throw last;
    }, { retries: 2, sleep }),
    err => err === last,
  );
  assert.equal(calls, 3);
  assert.deepEqual(delays, [100, 200]);
});
