import test from 'node:test';
import assert from 'node:assert/strict';
import { createRouter, compose, parseQuery, HttpError } from '../src/index.js';

// --- next() called multiple times -------------------------------------------

test('global middleware calling next() twice does not re-run the handler', async () => {
  const router = createRouter();
  let runs = 0;
  router.use(async (ctx, next) => {
    await next();
    await next();
  });
  router.get('/x', (ctx) => {
    runs += 1;
    ctx.res.text('ok');
  });
  const res = await router.handle({ url: '/x' });
  assert.equal(runs, 1);
  assert.equal(res.status, 500);
  assert.deepEqual(JSON.parse(res.body), { error: 'Internal Server Error' });
});

test('the second next() rejects with "next() called multiple times" and reaches onError', async () => {
  const router = createRouter();
  const seen = [];
  router.use(async (ctx, next) => {
    await next();
    await next();
  });
  router.get('/x', (ctx) => ctx.res.text('ok'));
  router.onError((err, ctx) => {
    seen.push(err);
    ctx.res.status(418).text('handled');
  });
  const res = await router.handle({ url: '/x' });
  assert.equal(seen.length, 1);
  assert.ok(seen[0] instanceof Error);
  assert.equal(seen[0].message, 'next() called multiple times');
  assert.equal(res.status, 418);
  assert.equal(res.body, 'handled');
});

test('route-level handler chains are guarded too', async () => {
  const router = createRouter();
  let runs = 0;
  router.get(
    '/y',
    async (ctx, next) => {
      await next();
      await next();
    },
    (ctx) => {
      runs += 1;
      ctx.res.text('y');
    },
  );
  const res = await router.handle({ url: '/y' });
  assert.equal(runs, 1);
  assert.equal(res.status, 500);
});

test('compose: a middleware may catch the double-next rejection itself', async () => {
  const order = [];
  const fn = compose([
    async (ctx, next) => {
      order.push('a');
      await next();
      await assert.rejects(next(), { message: 'next() called multiple times' });
      order.push('a-end');
    },
    async () => {
      order.push('b');
    },
  ]);
  await fn({});
  assert.deepEqual(order, ['a', 'b', 'a-end']);
});

test('normal chains with several middleware still run each step exactly once', async () => {
  const router = createRouter();
  const order = [];
  router.use(async (ctx, next) => {
    order.push(1);
    await next();
    order.push(6);
  });
  router.use(async (ctx, next) => {
    order.push(2);
    await next();
    order.push(5);
  });
  router.get(
    '/z',
    async (ctx, next) => {
      order.push(3);
      await next();
    },
    (ctx) => {
      order.push(4);
      ctx.res.json({ ok: true });
    },
  );
  const res = await router.handle({ url: '/z' });
  assert.equal(res.status, 200);
  assert.deepEqual(order, [1, 2, 3, 4, 5, 6]);
});

// --- HEAD responses ----------------------------------------------------------

test('HEAD content-length counts UTF-8 bytes of the GET body', async () => {
  const router = createRouter();
  router.get('/u', (ctx) => ctx.res.text('héllo ✓'));
  const get = await router.handle({ method: 'GET', url: '/u' });
  const head = await router.handle({ method: 'HEAD', url: '/u' });
  assert.equal(get.headers['content-length'], String(Buffer.byteLength('héllo ✓')));
  assert.equal(head.headers['content-length'], get.headers['content-length']);
  assert.equal(head.body, '');
});

test('HEAD keeps the status and headers of the GET response (JSON)', async () => {
  const router = createRouter();
  router.get('/items/:id', (ctx) => {
    ctx.res.set('x-item', ctx.params.id);
    ctx.res.json({ id: ctx.params.id, tags: ['a', 'b'] }, 201);
  });
  const get = await router.handle({ method: 'GET', url: '/items/7' });
  const head = await router.handle({ method: 'HEAD', url: '/items/7' });
  assert.equal(head.status, 201);
  assert.deepEqual(head.headers, get.headers);
  assert.equal(head.headers['content-length'], String(get.body.length));
  assert.equal(head.body, '');
});

test('HEAD on an error response keeps the error content-length but sends no body', async () => {
  const router = createRouter();
  router.get('/boom', () => {
    throw new HttpError(422, 'bad thing happened');
  });
  const get = await router.handle({ method: 'GET', url: '/boom' });
  const head = await router.handle({ method: 'HEAD', url: '/boom' });
  assert.equal(get.body, '{"error":"bad thing happened"}');
  assert.equal(head.status, 422);
  assert.equal(head.body, '');
  assert.equal(head.headers['content-length'], get.headers['content-length']);
  assert.notEqual(head.headers['content-length'], '0');
});

test('204 responses still carry no content-length, for GET and HEAD', async () => {
  const router = createRouter();
  router.get('/e', (ctx) => ctx.res.empty());
  for (const method of ['GET', 'HEAD']) {
    const res = await router.handle({ method, url: '/e' });
    assert.equal(res.status, 204);
    assert.equal(res.body, '');
    assert.equal(res.headers['content-length'], undefined);
  }
});

// --- query strings -----------------------------------------------------------

test('query values keep "=" characters after the first one', async () => {
  const router = createRouter();
  router.get('/sig', (ctx) => ctx.res.json(ctx.req.query.sig));
  const res = await router.handle({ url: '/sig?sig=YWJj==' });
  assert.equal(JSON.parse(res.body), 'YWJj==');
});

test('parseQuery splits each pair on the first "=" only', () => {
  const q = parseQuery('?a==&b=x=y=z&c&d=1');
  assert.equal(q.a, '=');
  assert.equal(q.b, 'x=y=z');
  assert.equal(q.c, '');
  assert.equal(q.d, '1');
});

test('repeated keys with "=" in their values still collect into ordered arrays', () => {
  const q = parseQuery('t=a=1&t=b=2&t=c%3D3&t=d+e');
  assert.deepEqual(q.t, ['a=1', 'b=2', 'c=3', 'd e']);
});
