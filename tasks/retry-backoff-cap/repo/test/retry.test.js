import test from 'node:test';
import assert from 'node:assert/strict';
import { retry } from '../src/retry.js';

test('resolves with the result once fn succeeds', async () => {
  let calls = 0;
  const result = await retry(
    async () => {
      calls++;
      if (calls < 2) throw new Error('flaky');
      return 'ok';
    },
    { sleep: async () => {} },
  );
  assert.equal(result, 'ok');
  assert.equal(calls, 2);
});

test('retries: 3 means at most 4 calls', async () => {
  let calls = 0;
  await assert.rejects(
    retry(async () => {
      calls++;
      throw new Error('down');
    }, { retries: 3, sleep: async () => {} }),
  );
  assert.equal(calls, 4);
});
