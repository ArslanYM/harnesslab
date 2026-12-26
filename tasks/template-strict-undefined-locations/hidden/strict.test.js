import test from 'node:test';
import assert from 'node:assert/strict';
import * as index from '../src/index.js';
import {
  TemplateError,
  TemplateSyntaxError,
  TemplateRuntimeError,
  UndefinedError,
} from '../src/errors.js';

const { Environment } = index;
const strict = () => new Environment({ strict: true });

/** Assert that fn throws an error of class Cls with the given located fields. */
function throwsLocated(fn, Cls, { reason, line, column, name = '<template>', pos }) {
  assert.throws(fn, (err) => {
    assert.ok(err instanceof Cls, `expected ${Cls.name}, got ${err && err.name}: ${err && err.message}`);
    assert.equal(err.reason, reason);
    assert.equal(err.line, line, 'line');
    assert.equal(err.column, column, 'column');
    assert.equal(err.templateName, name);
    assert.equal(err.message, `${reason} (${name}:${line}:${column})`);
    if (pos !== undefined) assert.equal(err.pos, pos, 'pos');
    return true;
  });
}

test('UndefinedError is exported and is a TemplateRuntimeError', () => {
  assert.equal(index.UndefinedError, UndefinedError);
  const e = new UndefinedError('"x" is undefined', 3);
  assert.ok(e instanceof TemplateRuntimeError);
  assert.ok(e instanceof TemplateError);
  assert.equal(e.name, 'UndefinedError');
  assert.equal(e.pos, 3);
});

test('lenient mode (default) behaves as before', () => {
  const env = new Environment();
  assert.equal(env.render('[{{ a.b.c }}][{{ xs[9] }}][{{ none_val.x }}]', { xs: [], none_val: null }), '[][][]');
  assert.equal(env.render('{% for x in missing %}x{% else %}empty{% endfor %}'), 'empty');
  assert.equal(env.render('{% if missing %}y{% else %}n{% endif %}'), 'n');
  assert.equal(new Environment({ strict: false }).render('{{ nope }}ok'), 'ok');
});

test('strict: undefined variables throw with position', () => {
  throwsLocated(() => strict().render('Hello\n  {{ usr.name }}', { user: {} }), UndefinedError, {
    reason: '"usr" is undefined', line: 2, column: 6, pos: 11,
  });
  throwsLocated(() => strict().render('{% set total = price * qty %}', { price: 2 }), UndefinedError, {
    reason: '"qty" is undefined', line: 1, column: 24,
  });
  throwsLocated(() => strict().render('{% if flag %}x{% endif %}'), UndefinedError, {
    reason: '"flag" is undefined', line: 1, column: 7,
  });
  throwsLocated(() => strict().render('{% for x in itemz %}{% endfor %}'), UndefinedError, {
    reason: '"itemz" is undefined', line: 1, column: 13,
  });
  throwsLocated(() => strict().render('{{ loop.index }}'), UndefinedError, {
    reason: '"loop" is undefined', line: 1, column: 4,
  });
});

test('strict: missing properties quote the path as written', () => {
  const ctx = { user: { name: 'Ada', profile: null, tags: ['a'] }, items: [{ name: 'x' }], idx: 5 };
  throwsLocated(() => strict().render('{{ user.email }}', ctx), UndefinedError, {
    reason: '"user.email" is undefined', line: 1, column: 4,
  });
  throwsLocated(() => strict().render('ab\n{{  items[idx].name }}', ctx), UndefinedError, {
    reason: '"items[idx]" is undefined', line: 2, column: 5,
  });
  throwsLocated(() => strict().render('{{ user.tags[ 3 ] }}', ctx), UndefinedError, {
    reason: '"user.tags[ 3 ]" is undefined', line: 1, column: 4,
  });
  throwsLocated(() => strict().render('{{ user.toString }}', ctx), UndefinedError, {
    reason: '"user.toString" is undefined', line: 1, column: 4,
  });
});

test('strict: reading a property of null or undefined', () => {
  const ctx = { user: { profile: null, nick: undefined } };
  throwsLocated(() => strict().render('{{ user.profile.avatar }}', ctx), UndefinedError, {
    reason: '"user.profile" is null', line: 1, column: 4,
  });
  throwsLocated(() => strict().render('{{ x  }}{{ user.nick.length }}', { ...ctx, x: 1 }), UndefinedError, {
    reason: '"user.nick" is undefined', line: 1, column: 12,
  });
});

test('strict: defined values, including falsy ones, still render', () => {
  const env = strict();
  const ctx = { zero: 0, empty: '', nil: null, undef: undefined, list: [1, 2], obj: { a: { b: false } } };
  assert.equal(env.render('[{{ zero }}][{{ empty }}][{{ nil }}][{{ undef }}][{{ obj.a.b }}][{{ list[1] }}][{{ list.length }}]', ctx), '[0][][][][false][2][2]');
  assert.equal(env.render('{% for x in list %}{{ loop.index }}{{ x }}{% endfor %}', ctx), '1122');
  assert.equal(env.render('{% set y = zero + 1 %}{{ y }}', ctx), '1');
  assert.equal(env.render('{% if nil is defined %}d{% endif %}', ctx), 'd');
});

test('strict: the default filter accepts missing lookup chains', () => {
  const env = strict();
  const ctx = { user: { name: 'Ada', profile: null } };
  assert.equal(env.render('{{ user.nick | default("anon") }}', ctx), 'anon');
  assert.equal(env.render('{{ missing.a.b | default(1) }}', ctx), '1');
  assert.equal(env.render('{{ user.profile.avatar | default("none") }}', ctx), 'none');
  assert.equal(env.render('{{ user.name | default("x") | upper }}', ctx), 'ADA');
  // index expressions inside [] are still strict
  throwsLocated(() => env.render('{{ user[key] | default("x") }}', ctx), UndefinedError, {
    reason: '"key" is undefined', line: 1, column: 9,
  });
  // the exemption only applies when the input itself is a lookup chain
  throwsLocated(() => env.render('{{ missing | upper | default("x") }}', ctx), UndefinedError, {
    reason: '"missing" is undefined', line: 1, column: 4,
  });
  throwsLocated(() => env.render('{{ (gone ~ "") | default("x") }}', ctx), UndefinedError, {
    reason: '"gone" is undefined', line: 1, column: 5,
  });
  // other filters get no exemption
  throwsLocated(() => env.render('{{ user.nick | upper }}', ctx), UndefinedError, {
    reason: '"user.nick" is undefined', line: 1, column: 4,
  });
});

test('is defined / is not defined in both modes', () => {
  for (const env of [new Environment(), strict()]) {
    const ctx = { user: { email: 'a@b', none_field: null }, n: 2 };
    const r = (src) => env.render(src, ctx);
    assert.equal(r('{% if user.email is defined %}E{% endif %}'), 'E');
    assert.equal(r('{% if user.phone is defined %}P{% else %}-{% endif %}'), '-');
    assert.equal(r('{% if user.phone is not defined %}NP{% endif %}'), 'NP');
    assert.equal(r('{% if ghost.deep.path is defined %}G{% else %}no{% endif %}'), 'no');
    assert.equal(r('{{ user.none_field is defined }}'), 'true');
    assert.equal(r('{{ not ghost is defined }}'), 'true');
    assert.equal(r('{{ n is defined and n > 1 }}'), 'true');
    assert.equal(r('{{ ghost is defined and ghost > 1 }}'), 'false');
    assert.equal(r('{{ n + 1 is defined }}'), 'true');
  }
  throwsLocated(() => strict().render('{{ user[k] is defined }}', { user: {} }), UndefinedError, {
    reason: '"k" is undefined', line: 1, column: 9,
  });
});

test('is <unknown test> is a located syntax error', () => {
  throwsLocated(() => new Environment().compile('a\n{{ x is empty }}', { name: 't.html' }), TemplateSyntaxError, {
    reason: 'Unknown test "empty"', line: 2, column: 9, name: 't.html',
  });
  throwsLocated(() => new Environment().compile('{{ x is 3 }}'), TemplateSyntaxError, {
    reason: 'Expected a name, got number 3', line: 1, column: 9,
  });
});

test('runtime errors now carry positions', () => {
  const env = new Environment();
  throwsLocated(() => env.render('x\n{{ a | shout }}', { a: 1 }), TemplateRuntimeError, {
    reason: 'No filter named "shout"', line: 2, column: 8,
  });
  throwsLocated(() => env.render('{{ 10 / (n - n) }}', { n: 3 }), TemplateRuntimeError, {
    reason: 'Division by zero', line: 1, column: 7,
  });
  throwsLocated(() => env.render('{% if a < "b" %}{% endif %}', { a: 1 }), TemplateRuntimeError, {
    reason: 'Cannot compare number and string', line: 1, column: 9,
  });
  throwsLocated(() => env.render('{{ 1 not in 5 }}'), TemplateRuntimeError, {
    reason: 'Cannot test membership in number', line: 1, column: 6,
  });
  throwsLocated(() => env.render('{{ "a" - 1 }}'), TemplateRuntimeError, {
    reason: 'Unsupported operand types for -: string and number', line: 1, column: 8,
  });
  throwsLocated(() => env.render('{{ -s }}', { s: 'x' }), TemplateRuntimeError, {
    reason: 'Unsupported operand type for unary -: string', line: 1, column: 4,
  });
  throwsLocated(() => env.render('{% for x in  count %}{% endfor %}', { count: 3 }), TemplateRuntimeError, {
    reason: 'Cannot iterate over number', line: 1, column: 14,
  });
});

test('located errors: name, snippet, pos, compile vs render', () => {
  const env = new Environment();
  const source = 'first\n  {{ "open }}\nlast';
  assert.throws(() => env.compile(source, { name: 'mail.txt' }), (err) => {
    assert.ok(err instanceof TemplateSyntaxError);
    assert.equal(err.pos, 11);
    assert.equal(err.templateName, 'mail.txt');
    assert.equal(err.line, 2);
    assert.equal(err.column, 6);
    assert.equal(err.reason, 'Unterminated string');
    assert.equal(err.message, 'Unterminated string (mail.txt:2:6)');
    assert.equal(err.snippet, '  {{ "open }}\n     ^');
    return true;
  });
  const tpl = env.compile('ok {{ a.b | nope }}', { name: 'a.html' });
  assert.equal(tpl.name, 'a.html');
  throwsLocated(() => tpl.render({ a: {} }), TemplateRuntimeError, {
    reason: 'No filter named "nope"', line: 1, column: 13, name: 'a.html', pos: 12,
  });
  throwsLocated(() => env.compile('{% endif %}'), TemplateSyntaxError, {
    reason: 'Unexpected "endif"', line: 1, column: 4,
  });
  throwsLocated(() => strict().compile('{{ x }}').render({}), UndefinedError, {
    reason: '"x" is undefined', line: 1, column: 4,
  });
});

test('errors that are not TemplateErrors pass through untouched', () => {
  const boom = new RangeError('kaput');
  const env = new Environment({ filters: { explode: () => { throw boom; } } });
  assert.throws(() => env.render('{{ 1 | explode }}', {}, { name: 'x' }), (err) => {
    assert.equal(err, boom);
    assert.equal(err.message, 'kaput');
    assert.equal(err.line, undefined);
    assert.equal(err.templateName, undefined);
    return true;
  });
});
