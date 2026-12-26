import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp, HttpError, RouteError } from '../src/app.js';
import { HttpError as CoreHttpError } from '../src/core/errors.js';
import { inject, tryMatch } from '../src/testing.js';
import { cors } from '../src/plugins/cors.js';
import { requestId } from '../src/plugins/request-id.js';
import { bodyLimit } from '../src/plugins/body-limit.js';
import { timing } from '../src/plugins/timing.js';

test('405 with Allow, HEAD fallback and specificity ordering', async () => {
  const app = createApp();
  app.get('/items/:id', (ctx) => ctx.reply.json({ by: 'param', id: ctx.params.id }));
  app.get('/items/new', (ctx) => ctx.reply.json({ by: 'static' }));
  app.delete('/items/:id', (ctx) => ctx.reply.code(204).send(''));
  assert.deepEqual((await inject(app, 'GET', '/items/new')).json(), { by: 'static' });
  assert.deepEqual((await inject(app, 'GET', '/items/9')).json(), { by: 'param', id: '9' });
  const head = await inject(app, 'HEAD', '/items/9');
  assert.equal(head.body, '');
  assert.equal(head.headers['content-length'], '23');
  const bad = await inject(app, 'POST', '/items/9');
  assert.equal(bad.status, 405);
  assert.equal(bad.headers.allow, 'GET, HEAD, DELETE');
  assert.deepEqual(bad.json(), { error: { status: 405, message: 'Method Not Allowed' } });
});

test('error handler chain, hidden 500s and handlers that forget to reply', async () => {
  const app = createApp();
  const seen = [];
  app.get('/boom', () => {
    throw new Error('secret');
  });
  app.get('/teapot', () => {
    throw new CoreHttpError(418, 'short and stout', { headers: { 'x-tea': 'yes' } });
  });
  app.get('/silent', () => {});
  app.onError((err) => {
    seen.push(err.message);
    throw err;
  });
  const boom = await inject(app, 'GET', '/boom');
  assert.equal(boom.status, 500);
  assert.deepEqual(boom.json(), { error: { status: 500, message: 'Internal Server Error' } });
  const tea = await inject(app, 'GET', '/teapot');
  assert.equal(tea.status, 418);
  assert.equal(tea.headers['x-tea'], 'yes');
  assert.equal(tea.json().error.message, 'short and stout');
  const silent = await inject(app, 'GET', '/silent');
  assert.deepEqual(silent.json(), { error: { status: 500, message: 'Handler did not send a reply' } });
  assert.deepEqual(seen, ['secret', 'short and stout', 'Handler did not send a reply']);
});

test('invalid requests and malformed params are 4xx/5xx responses', async () => {
  const app = createApp();
  app.get('/u/:id', (ctx) => ctx.reply.send(ctx.params.id));
  const bad = await inject(app, 'GET', '/u/%E0%A4%A');
  assert.equal(bad.status, 400);
  assert.equal(bad.json().error.message, 'Invalid URL encoding in "id"');
  const trace = await app.handle({ method: 'TRACE', url: '/u/1' });
  assert.equal(trace.status, 501);
  assert.deepEqual(JSON.parse(trace.body), { error: { status: 501, message: 'Error' } });
});

test('route definition errors are the shared RouteError', () => {
  const app = createApp();
  assert.throws(() => app.route('BREW', '/x', () => {}), (err) => err instanceof RouteError && err.message === 'Unknown method "BREW"');
  assert.throws(() => app.get('/x'), { message: 'Route "GET /x" has no handlers' });
  assert.throws(() => app.get('/a/:id/:id', () => {}), RouteError);
  assert.ok(new CoreHttpError(400) instanceof HttpError);
});

test('basePath, scoped middleware, mount, decorate and onResponse', async () => {
  const api = createApp({ basePath: '/api' });
  const calls = [];
  api.use('/admin', async (ctx, next) => {
    calls.push(`admin:${ctx.path}`);
    await next();
  });
  api.get('/admin/stats', (ctx) => ctx.reply.json({ ok: true }));
  api.get('/public', (ctx) => ctx.reply.json({ greeting: ctx.greeting }));
  api.decorate('greeting', 'hi');
  assert.throws(() => api.decorate('greeting', 'again'), { message: 'Decoration "greeting" already exists' });

  const v1 = createApp();
  v1.use(async (ctx, next) => {
    ctx.state.v1 = true;
    await next();
  });
  v1.get('/ping', (ctx) => ctx.reply.json({ v1: ctx.state.v1 === true }));
  api.mount('/v1', v1);

  const responses = [];
  api.onResponse((ctx, res) => responses.push(`${ctx.method} ${ctx.path} ${res.status}`));

  assert.deepEqual((await inject(api, 'GET', '/api/admin/stats')).json(), { ok: true });
  assert.deepEqual((await inject(api, 'GET', '/api/public')).json(), { greeting: 'hi' });
  assert.deepEqual((await inject(api, 'GET', '/api/v1/ping')).json(), { v1: true });
  assert.equal((await inject(api, 'GET', '/public')).status, 404);
  assert.deepEqual(calls, ['admin:/api/admin/stats']);
  assert.deepEqual(responses, ['GET /api/admin/stats 200', 'GET /api/public 200', 'GET /api/v1/ping 200', 'GET /public 404']);
  assert.deepEqual(api.routes().map((r) => `${r.method} ${r.pattern}`), ['GET /api/admin/stats', 'GET /api/public', 'GET /api/v1/ping']);
});

test('plugins keep working against the refactored app', async () => {
  const app = createApp();
  let t = 100;
  app.use(timing({ now: () => (t += 12.34) }));
  app.use(requestId({ generate: () => 'gen-1' }));
  app.use(cors({ origins: ['https://ok.test'], maxAge: 60 }));
  app.use(bodyLimit(5));
  app.post('/echo', (ctx) => ctx.reply.send(String(ctx.body)));

  const ok = await inject(app, 'POST', '/echo', { headers: { origin: 'https://ok.test' }, body: 'abc' });
  assert.equal(ok.body, 'abc');
  assert.equal(ok.headers['access-control-allow-origin'], 'https://ok.test');
  assert.equal(ok.headers.vary, 'Origin');
  assert.equal(ok.headers['x-request-id'], 'gen-1');
  assert.equal(ok.headers['server-timing'], 'total;dur=12.3');

  const big = await inject(app, 'POST', '/echo', { headers: { 'x-request-id': 'abc.1' }, body: 'too long' });
  assert.equal(big.status, 413);
  assert.deepEqual(big.json(), { error: { status: 413, message: 'Body of 8 bytes exceeds limit of 5', code: 'BODY_TOO_LARGE' } });
  assert.equal(big.headers['x-request-id'], 'abc.1');

  const evil = await inject(app, 'POST', '/echo', { headers: { origin: 'https://evil.test' }, body: '' });
  assert.equal(evil.status, 403);
  assert.equal(evil.json().error.code, 'CORS_ORIGIN');

  const pre = await inject(app, 'OPTIONS', '/echo', {
    headers: { origin: 'https://ok.test', 'access-control-request-method': 'POST', 'access-control-request-headers': 'x-a' },
  });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers['access-control-allow-headers'], 'x-a');
  assert.equal(pre.headers['access-control-max-age'], '60');
  assert.deepEqual(tryMatch('/r/:id(\\d+)', '/r/12'), { id: '12' });
  assert.equal(tryMatch('/r/:id(\\d+)', '/r/x'), null);
});
