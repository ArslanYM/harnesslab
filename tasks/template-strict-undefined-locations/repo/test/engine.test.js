import test from 'node:test';
import assert from 'node:assert/strict';
import { Environment, TemplateSyntaxError } from '../src/index.js';

test('lenient by default: missing values render empty', () => {
  const env = new Environment();
  assert.equal(env.render('[{{ user.name }}|{{ nope }}]', { user: {} }), '[|]');
});

test('strict mode rejects undefined variables', () => {
  const env = new Environment({ strict: true });
  assert.equal(env.render('Hi {{ name }}', { name: 'Ada' }), 'Hi Ada');
  assert.throws(() => env.render('Hi {{ nmae }}', { name: 'Ada' }), { name: 'UndefinedError' });
});

test('errors report template name, line and column', () => {
  const env = new Environment();
  assert.throws(() => env.render('line one\n{% if %}', {}, { name: 'page.html' }), (err) => {
    assert.ok(err instanceof TemplateSyntaxError);
    assert.equal(err.line, 2);
    assert.equal(err.column, 7);
    assert.equal(err.message, 'Unexpected "%}" (page.html:2:7)');
    return true;
  });
});
