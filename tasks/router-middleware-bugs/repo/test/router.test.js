import test from 'node:test';
import assert from 'node:assert/strict';
import { createRouter } from '../src/index.js';

test('routes GET requests with params and returns JSON', async () => {
  const router = createRouter();
  router.get('/users/:id', (ctx) => ctx.res.json({ id: ctx.params.id, q: ctx.req.query.q }));
  const res = await router.handle({ method: 'GET', url: '/users/42?q=x' });
  assert.equal(res.status, 200);
  assert.equal(res.body, '{"id":"42","q":"x"}');
  assert.equal(res.headers['content-type'], 'application/json; charset=utf-8');
});

test('unknown paths give a 404 JSON error', async () => {
  const router = createRouter();
  router.get('/', (ctx) => ctx.res.text('home'));
  const res = await router.handle({ url: '/nope' });
  assert.equal(res.status, 404);
  assert.deepEqual(JSON.parse(res.body), { error: 'No route for GET /nope' });
});

test('HEAD falls back to the GET route with an empty body and GET content-length', async () => {
  const router = createRouter();
  router.get('/hello', (ctx) => ctx.res.text('hello world'));
  const res = await router.handle({ method: 'HEAD', url: '/hello' });
  assert.equal(res.status, 200);
  assert.equal(res.body, '');
  assert.equal(res.headers['content-length'], '11');
});
