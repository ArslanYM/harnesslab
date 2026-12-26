import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { inject } from '../src/testing.js';

test('routes requests and renders JSON', async () => {
  const app = createApp();
  app.get('/users/:id(\\d+)', (ctx) => ctx.reply.json({ id: ctx.params.id }));
  const res = await inject(app, 'GET', '/users/7');
  assert.equal(res.status, 200);
  assert.deepEqual(res.json(), { id: '7' });
});

test('unknown routes give a 404 with an error body', async () => {
  const app = createApp();
  app.get('/', (ctx) => ctx.reply.send('home'));
  const res = await inject(app, 'GET', '/missing');
  assert.equal(res.status, 404);
  assert.deepEqual(res.json(), {
    error: { status: 404, message: 'Route GET /missing not found', code: 'ROUTE_NOT_FOUND' },
  });
});
