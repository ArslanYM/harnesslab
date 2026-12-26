import test from 'node:test';
import assert from 'node:assert/strict';
import { createRouter } from '../src/index.js';

test('routes with params, groups and 404s', async () => {
  const router = createRouter();
  router.group('/api', (api) => {
    api.get('/users/:id', (ctx) => ctx.json({ id: ctx.params.id }));
  });
  const ok = await router.handle({ method: 'GET', url: '/api/users/abc' });
  assert.equal(ok.status, 200);
  assert.deepEqual(JSON.parse(ok.body), { id: 'abc' });
  const missing = await router.handle({ method: 'GET', url: '/api/nope' });
  assert.equal(missing.status, 404);
});

test('int params only match digits and are converted to numbers', async () => {
  const router = createRouter();
  router.get('/users/:id<int>', (ctx) => ctx.json({ id: ctx.params.id }));
  const ok = await router.handle({ method: 'GET', url: '/users/42' });
  assert.equal(ok.status, 200);
  assert.deepEqual(JSON.parse(ok.body), { id: 42 });
  const bad = await router.handle({ method: 'GET', url: '/users/abc' });
  assert.equal(bad.status, 404);
});
