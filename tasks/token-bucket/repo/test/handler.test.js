import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from '../src/handler.js';
import { defaultRoutes } from '../src/routes.js';
import { TokenBucket } from '../src/token-bucket.js';

test('routes requests and 404s unknown paths', async () => {
  const handle = createHandler({ routes: defaultRoutes });
  assert.deepEqual(await handle({ method: 'get', path: '/health' }), { status: 200, body: { ok: true } });
  assert.equal((await handle({ method: 'GET', path: '/nope' })).status, 404);
});
test('bucket starts full and empties', () => {
  const b = new TokenBucket({ capacity: 2, refillPerSecond: 1, now: () => 0 });
  assert.equal(b.tryRemove(), true);
  assert.equal(b.tryRemove(), true);
  assert.equal(b.tryRemove(), false);
});
