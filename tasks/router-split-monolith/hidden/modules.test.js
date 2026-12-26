import test from 'node:test';
import assert from 'node:assert/strict';
import { HttpError, RouteError, STATUS_CODES, toHttpError } from '../src/core/errors.js';
import { compilePath, matchPath, compareRoutes } from '../src/core/path.js';
import { compose } from '../src/core/compose.js';
import { parseQuery, parseRequest } from '../src/core/request.js';
import { createReply, finalizeReply } from '../src/core/reply.js';

test('HttpError keeps its defaults, frozen headers and toJSON', () => {
  const e = new HttpError(404);
  assert.equal(e.message, 'Not Found');
  assert.equal(e.name, 'HttpError');
  assert.equal(e.expose, true);
  assert.equal(e.code, null);
  assert.deepEqual(e.toJSON(), { error: { status: 404, message: 'Not Found' } });
  const hidden = new HttpError(503, 'db down', { headers: { 'retry-after': '5' }, code: 'DB' });
  assert.equal(hidden.expose, false);
  assert.ok(Object.isFrozen(hidden.headers));
  assert.deepEqual(hidden.toJSON(), { error: { status: 503, message: 'Service Unavailable', code: 'DB' } });
  assert.equal(new HttpError(418).message, 'HTTP 418');
  assert.throws(() => new HttpError(302), { name: 'TypeError', message: 'HttpError status must be an integer 400-599, got 302' });
  assert.equal(STATUS_CODES[413], 'Payload Too Large');
  assert.ok(Object.isFrozen(STATUS_CODES));
});

test('toHttpError passes HttpErrors through and hides everything else', () => {
  const e = new HttpError(409, 'dup');
  assert.equal(toHttpError(e), e);
  const wrapped = toHttpError(new Error('secret'));
  assert.ok(wrapped instanceof HttpError);
  assert.equal(wrapped.status, 500);
  assert.equal(wrapped.expose, false);
  assert.deepEqual(wrapped.toJSON(), { error: { status: 500, message: 'Internal Server Error' } });
});

test('compilePath caches frozen results and records keys and ranks', () => {
  const a = compilePath('/users/:id(\\d+)/posts/:slug?');
  assert.equal(compilePath('/users/:id(\\d+)/posts/:slug?'), a);
  assert.ok(Object.isFrozen(a));
  assert.deepEqual(a.keys, ['id', 'slug']);
  assert.deepEqual(a.ranks, [4, 3, 4, 1]);
  assert.deepEqual(compilePath('/').keys, []);
  assert.deepEqual(compilePath('/files/*').ranks, [4, 0]);
});

test('compilePath throws the shared RouteError with the same messages', () => {
  const cases = [
    ['users', 'Pattern must start with "/": "users"'],
    ['/a/:id/:id', 'Duplicate parameter "id" in "/a/:id/:id"'],
    ['/a/*/b', 'Wildcard must be the last segment in "/a/*/b"'],
    ['/a/:x?/b', 'Optional parameter "x" must be last in "/a/:x?/b"'],
    ['/a/:id(\\d+', 'Unbalanced parenthesis in "/a/:id(\\d+"'],
    ['/a/:id()', 'Empty constraint for "id" in "/a/:id()"'],
    ['/a//b', 'Empty segment in "/a//b"'],
    ['/a/:', 'Missing parameter name in "/a/:"'],
    ['/a/:id-x', 'Unexpected "-x" after parameter "id" in "/a/:id-x"'],
  ];
  for (const [pattern, message] of cases) {
    assert.throws(() => compilePath(pattern), (err) => {
      assert.ok(err instanceof RouteError, pattern);
      assert.equal(err.message, message);
      assert.equal(err.pattern, pattern);
      return true;
    });
  }
  assert.throws(() => compilePath(42), { name: 'RouteError', message: 'Pattern must be a string' });
});

test('matchPath decodes params, omits absent optionals and rejects bad encoding with HttpError 400', () => {
  const c = compilePath('/u/:id/:tab?');
  assert.deepEqual(matchPath(c, '/u/a%20b'), { id: 'a b' });
  assert.deepEqual(matchPath(c, '/u/1/posts/'), { id: '1', tab: 'posts' });
  assert.equal(matchPath(c, '/u'), null);
  assert.deepEqual(matchPath(compilePath('/f/*'), '/f/a/b%2Fc'), { '*': 'a/b/c' });
  assert.deepEqual(matchPath(compilePath('/f/*'), '/f'), {});
  assert.deepEqual(matchPath(compilePath('/'), ''), {});
  assert.throws(() => matchPath(c, '/u/%E0%A4%A'), (err) => {
    assert.ok(err instanceof HttpError);
    assert.equal(err.status, 400);
    assert.equal(err.message, 'Invalid URL encoding in "id"');
    return true;
  });
});

test('compareRoutes sorts route records by rank, then registration order', () => {
  const rec = (pattern, order) => ({ path: compilePath(pattern), order });
  const routes = [rec('/a/*', 0), rec('/a/:x', 1), rec('/a/b', 2), rec('/a/:x(\\d+)', 3), rec('/a', 4), rec('/a/:y', 5)];
  assert.deepEqual(
    routes.sort(compareRoutes).map((r) => `${r.path.pattern}#${r.order}`),
    ['/a/b#2', '/a/:x(\\d+)#3', '/a/:x#1', '/a/:y#5', '/a/*#0', '/a#4'],
  );
});

test('compose keeps its ordering, validation and double-next guard', async () => {
  assert.throws(() => compose([() => {}, 'nope']), { name: 'TypeError', message: 'Middleware at index 1 is not a function' });
  assert.throws(() => compose('x'), { name: 'TypeError', message: 'compose() expects an array' });
  const order = [];
  const fn = compose([
    async (ctx, next) => {
      order.push(1);
      await next();
      order.push(4);
    },
    async (ctx, next) => {
      order.push(2);
      await next();
      await assert.rejects(next(), { message: 'next() called multiple times' });
    },
  ]);
  await fn({}, async () => order.push(3));
  assert.deepEqual(order, [1, 2, 3, 4]);
});

test('parseQuery and parseRequest behave as before', () => {
  assert.deepEqual(parseQuery('?a=1&a=2&b=x+y&c&d=%E0'), { a: ['1', '2'], b: 'x y', c: '', d: '%E0' });
  const req = parseRequest({ method: 'post', url: '/p/1?x=2#frag', headers: { 'X-Id': 7 }, body: 'hi' });
  assert.deepEqual(req, { method: 'POST', url: '/p/1?x=2#frag', path: '/p/1', query: { x: '2' }, headers: { 'x-id': '7' }, body: 'hi' });
  assert.throws(() => parseRequest({ method: 'TRACE', url: '/' }), (err) => err instanceof HttpError && err.status === 501 && err.message === 'Method TRACE not implemented');
  assert.throws(() => parseRequest(null), (err) => err instanceof HttpError && err.status === 400);
  assert.throws(() => parseRequest({ url: 'x' }), { message: 'Invalid request path "x"' });
});

test('createReply / finalizeReply serialise as before', () => {
  const r = createReply().code(201).send({ a: 1 });
  assert.equal(r.sent, true);
  assert.deepEqual(finalizeReply(r, 'GET'), {
    status: 201,
    headers: { 'content-type': 'application/json', 'content-length': '7' },
    body: '{"a":1}',
  });
  const t = createReply().send('héllo');
  assert.deepEqual(finalizeReply(t, 'HEAD'), {
    status: 200,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'content-length': '6' },
    body: '',
  });
  const n = createReply().type('text/html').code(204).send('x');
  assert.deepEqual(finalizeReply(n, 'GET'), { status: 204, headers: {}, body: '' });
  const e = createReply().send('');
  assert.deepEqual(finalizeReply(e, 'GET'), { status: 200, headers: { 'content-length': '0' }, body: '' });
  const redirect = createReply().redirect('/login', 303);
  assert.equal(redirect.getHeader('Location'), '/login');
  assert.equal(redirect.status, 303);
});
