import test from 'node:test';
import assert from 'node:assert/strict';
import { createRouter, describeRoutes, RouteDefinitionError } from '../src/index.js';

const echo = (tag) => (ctx) => ctx.json({ tag, params: ctx.params, pattern: ctx.route.pattern });

async function get(router, url, method = 'GET') {
  const res = await router.handle({ method, url });
  return { ...res, json: res.body ? JSON.parse(res.body) : undefined };
}

test('int params match only ASCII digits and become numbers', async () => {
  const router = createRouter();
  router.get('/users/:id<int>', echo('int'));
  const ok = await get(router, '/users/0042');
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.json.params, { id: 42 });
  assert.equal(ok.json.pattern, '/users/:id<int>');
  for (const bad of ['/users/abc', '/users/-1', '/users/1.5', '/users/12a', '/users/%20']) {
    assert.equal((await get(router, bad)).status, 404, bad);
  }
});

test('a failed constraint falls through to an untyped param, whatever the registration order', async () => {
  const router = createRouter();
  router.get('/users/:name', echo('name'));
  router.get('/users/:id<int>', echo('int'));
  const a = await get(router, '/users/7');
  assert.equal(a.json.tag, 'int');
  assert.deepEqual(a.json.params, { id: 7 });
  const b = await get(router, '/users/bob');
  assert.equal(b.json.tag, 'name');
  assert.deepEqual(b.json.params, { name: 'bob' });
});

test('typed params at one position are tried in first-registration order', async () => {
  const router = createRouter();
  router.get('/p/:slug<slug>', echo('slug'));
  router.get('/p/:id<int>', echo('int'));
  router.get('/p/:any', echo('any'));
  assert.equal((await get(router, '/p/42')).json.tag, 'slug');
  assert.equal((await get(router, '/p/hello-world')).json.tag, 'slug');
  assert.equal((await get(router, '/p/Hello')).json.tag, 'any');
  assert.equal((await get(router, '/p/a--b')).json.tag, 'any');

  const other = createRouter();
  other.get('/p/:id<int>', echo('int'));
  other.get('/p/:slug<slug>', echo('slug'));
  assert.equal((await get(other, '/p/42')).json.tag, 'int');
  assert.equal((await get(other, '/p/x-1')).json.tag, 'slug');
});

test('static segments still beat typed params', async () => {
  const router = createRouter();
  router.get('/users/:id<int>', echo('int'));
  router.get('/users/123', echo('static'));
  assert.equal((await get(router, '/users/123')).json.tag, 'static');
  assert.equal((await get(router, '/users/124')).json.tag, 'int');
});

test('lookup backtracks past a typed branch that dead-ends later', async () => {
  const router = createRouter();
  router.get('/a/:x<int>/b', echo('typed'));
  router.get('/a/:y/c', echo('plain'));
  const res = await get(router, '/a/5/c');
  assert.equal(res.json.tag, 'plain');
  assert.deepEqual(res.json.params, { y: '5' });
  assert.deepEqual((await get(router, '/a/5/b')).json.params, { x: 5 });
});

test('405 and Allow only count routes whose constraints match', async () => {
  const router = createRouter();
  router.post('/items/:id<int>', echo('post'));
  const notMatching = await get(router, '/items/abc');
  assert.equal(notMatching.status, 404);
  const matching = await get(router, '/items/3');
  assert.equal(matching.status, 405);
  assert.equal(matching.headers.allow, 'POST, OPTIONS');
});

test('typed optional params', async () => {
  const router = createRouter();
  router.get('/list/:page<int>?', echo('list'));
  assert.deepEqual((await get(router, '/list')).json.params, {});
  assert.deepEqual((await get(router, '/list/2')).json.params, { page: 2 });
  assert.equal((await get(router, '/list/two')).status, 404);
  assert.equal(router.routes()[0].pattern, '/list/:page<int>?');
});

test('uuid and alpha types; values stay strings', async () => {
  const router = createRouter();
  router.get('/o/:id<uuid>', echo('uuid'));
  router.get('/t/:name<alpha>', echo('alpha'));
  const id = '3F2504E0-4f89-11d3-9a0c-0305e82c3301';
  assert.deepEqual((await get(router, `/o/${id}`)).json.params, { id });
  assert.equal((await get(router, '/o/3f2504e0-4f89-11d3-9a0c-0305e82c330')).status, 404);
  assert.equal((await get(router, '/o/3f2504e04f8911d39a0c0305e82c3301')).status, 404);
  assert.deepEqual((await get(router, '/t/AbC')).json.params, { name: 'AbC' });
  assert.equal((await get(router, '/t/abc1')).status, 404);
});

test('constraints are checked against the percent-decoded segment', async () => {
  const router = createRouter();
  router.get('/n/:n<int>', echo('int'));
  router.get('/t/:name<alpha>', echo('alpha'));
  assert.deepEqual((await get(router, '/n/%31%32')).json.params, { n: 12 });
  assert.deepEqual((await get(router, '/t/%41bc')).json.params, { name: 'Abc' });
  assert.equal((await get(router, '/t/a%20b')).status, 404);
});

test('typed params work in group prefixes', async () => {
  const router = createRouter();
  router.group('/orgs/:org<slug>', (org) => {
    org.get('/repos/:num<int>', echo('repo'));
  });
  const res = await get(router, '/orgs/acme-inc/repos/9');
  assert.deepEqual(res.json.params, { org: 'acme-inc', num: 9 });
  assert.equal(res.json.pattern, '/orgs/:org<slug>/repos/:num<int>');
  assert.equal((await get(router, '/orgs/Acme/repos/9')).status, 404);
});

test('unknown or malformed param types are RouteDefinitionErrors', () => {
  const router = createRouter();
  assert.throws(() => router.get('/x/:id<integer>', echo('x')), (err) => {
    assert.ok(err instanceof RouteDefinitionError);
    assert.equal(err.message, 'Unknown param type "integer" in route "/x/:id<integer>"');
    return true;
  });
  assert.throws(() => router.get('/y/:id<>', echo('y')), RouteDefinitionError);
  assert.throws(() => router.get('/z/:id<int', echo('z')), RouteDefinitionError);
  assert.deepEqual(router.routes(), []);
});

test('routes with different types at one position do not conflict; same type does', () => {
  const router = createRouter();
  router.get('/u/:id<int>', echo('a'));
  router.get('/u/:id', echo('b'));
  router.get('/u/:s<slug>', echo('c'));
  assert.throws(() => router.get('/u/:n<int>', echo('d')), RouteDefinitionError);
  router.post('/u/:n<int>', echo('e'));
  assert.equal(router.routes().length, 4);
});

test('routes() and describeRoutes() show the param types', () => {
  const router = createRouter();
  router.get('/users/:id<int>', { name: 'users.show' }, echo('x'));
  router.delete('/users/:id<int>/', echo('x'));
  assert.deepEqual(router.routes(), [
    { method: 'GET', pattern: '/users/:id<int>', name: 'users.show' },
    { method: 'DELETE', pattern: '/users/:id<int>', name: null },
  ]);
  assert.equal(describeRoutes(router.routes()), 'GET     /users/:id<int>  users.show\nDELETE  /users/:id<int>');
});

test('url() validates typed params', () => {
  const router = createRouter();
  router.get('/users/:id<int>', { name: 'show' }, echo('x'));
  router.get('/pages/:slug<slug>/:n<int>?', { name: 'page' }, echo('x'));
  assert.equal(router.url('show', { id: 5 }), '/users/5');
  assert.equal(router.url('show', { id: '17' }), '/users/17');
  assert.equal(router.url('page', { slug: 'intro' }), '/pages/intro');
  assert.equal(router.url('page', { slug: 'intro', n: 3 }, { q: 'a b' }), '/pages/intro/3?q=a%20b');
  assert.throws(() => router.url('show', { id: 'abc' }), (err) => {
    assert.ok(err instanceof TypeError);
    assert.equal(err.message, 'Invalid value for param "id": expected int');
    return true;
  });
  assert.throws(() => router.url('show', { id: -3 }), { message: 'Invalid value for param "id": expected int' });
  assert.throws(() => router.url('page', { slug: 'Intro' }), { message: 'Invalid value for param "slug": expected slug' });
  assert.throws(() => router.url('show', {}), { message: 'Missing param "id"' });
});
