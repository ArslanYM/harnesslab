import test from 'node:test';
import assert from 'node:assert/strict';
import { parseExpression, evaluateExpression, isTruthy } from '../src/expression.js';
import { TemplateSyntaxError, TemplateRuntimeError } from '../src/errors.js';
import { createEngine } from '../src/index.js';

const run = (src, scope = {}, filters = {}) => evaluateExpression(parseExpression(src), scope, filters);

function throwsAt(fn, Cls, message, pos) {
  assert.throws(fn, (err) => {
    assert.ok(err instanceof Cls, `expected ${Cls.name}, got ${err && err.name}: ${err && err.message}`);
    assert.equal(err.message, message);
    assert.equal(err.pos, pos);
    return true;
  });
}

test('literals: numbers, strings with escapes, keywords', () => {
  assert.equal(run('42'), 42);
  assert.equal(run('3.25'), 3.25);
  assert.equal(run('"a\\"b"'), 'a"b');
  assert.equal(run("'it\\'s\\n\\t\\\\'"), "it's\n\t\\");
  assert.equal(run('true'), true);
  assert.equal(run('false'), false);
  assert.equal(run('null'), null);
  assert.equal(run('  7  '), 7);
});

test('arithmetic precedence, associativity and unary minus', () => {
  assert.equal(run('1 + 2 * 3'), 7);
  assert.equal(run('(1 + 2) * 3'), 9);
  assert.equal(run('10 - 4 - 3'), 3);
  assert.equal(run('20 / 2 / 5'), 2);
  assert.equal(run('7 % 4 * 2'), 6);
  assert.equal(run('-2 * 3'), -6);
  assert.equal(run('- -2'), 2);
  assert.equal(run('-a.b', { a: { b: 5 } }), -5);
});

test('string concatenation and arithmetic type errors', () => {
  assert.equal(run('"n=" + 1'), 'n=1');
  assert.equal(run('1 + "x"'), '1x');
  assert.equal(run('"a" + missing + null'), 'a');
  throwsAt(() => run('1 + true'), TemplateRuntimeError, 'Cannot apply "+" to number and boolean', 2);
  throwsAt(() => run('xs - 1', { xs: [] }), TemplateRuntimeError, 'Cannot apply "-" to array and number', 3);
  throwsAt(() => run('-name', { name: 'x' }), TemplateRuntimeError, 'Cannot apply "-" to string', 0);
  throwsAt(() => run('4 / (2 - 2)'), TemplateRuntimeError, 'Division by zero', 2);
  throwsAt(() => run('4 % 0'), TemplateRuntimeError, 'Division by zero', 2);
});

test('comparisons: strict equality, ordering, no chaining', () => {
  assert.equal(run('1 == 1'), true);
  assert.equal(run('1 == "1"'), false);
  assert.equal(run('null != missing'), true);
  assert.equal(run('"abc" < "abd"'), true);
  assert.equal(run('2 >= 2'), true);
  assert.equal(run('1 + 1 == 2'), true);
  throwsAt(() => run('1 < "2"'), TemplateRuntimeError, 'Cannot compare number and string', 2);
  throwsAt(() => run('missing > 1'), TemplateRuntimeError, 'Cannot compare undefined and number', 8);
  throwsAt(() => parseExpression('1 < 2 < 3'), TemplateSyntaxError, 'Unexpected token "<"', 6);
});

test('and / or / not: short-circuit, operand values, precedence', () => {
  assert.equal(run('0 or "x"'), 'x');
  assert.equal(run('"a" and "b"'), 'b');
  assert.equal(run('"" and nope'), '');
  assert.deepEqual(run('xs or "empty"', { xs: [] }), 'empty');
  assert.equal(run('not 0'), true);
  assert.equal(run('not not "a"'), true);
  assert.equal(run('not 1 == 2'), true);
  assert.equal(run('true or false and false'), true);
  // short-circuit: the right side is never evaluated
  assert.equal(run('false and (1 / 0)'), false);
  assert.equal(run('true or (x | nope)'), true);
});

test('ternary is right-associative, lowest before filters, evaluates one branch', () => {
  assert.equal(run('a ? "yes" : "no"', { a: 1 }), 'yes');
  assert.equal(run('a ? "yes" : "no"', { a: [] }), 'no');
  assert.equal(run('n > 1 ? "big" : n > 0 ? "one" : "none"', { n: 0 }), 'none');
  assert.equal(run('n > 1 ? "big" : n > 0 ? "one" : "none"', { n: 1 }), 'one');
  assert.equal(run('true ? 1 : 1 / 0'), 1);
  assert.equal(run('ok ? "a" : "b" | upper', { ok: false }, { upper: (v) => v.toUpperCase() }), 'B');
  throwsAt(() => parseExpression('a ? b | f : c'), TemplateSyntaxError, 'Unexpected token "|"', 6);
});

test('variables and member access use own properties only', () => {
  const scope = { user: { name: 'Ada', tags: ['x', 'y'] }, key: 'name', i: 1 };
  assert.equal(run('user.name', scope), 'Ada');
  assert.equal(run('user[key]', scope), 'Ada');
  assert.equal(run('user.tags[i]', scope), 'y');
  assert.equal(run('user.tags.length', scope), 2);
  assert.equal(run('"hey"[0]'), 'h');
  assert.equal(run('"hey".length'), 3);
  assert.equal(run('user.tags[-1]', scope), undefined);
  assert.equal(run('missing.deep.chain', scope), undefined);
  assert.equal(run('user.constructor', scope), undefined);
  assert.equal(run('toString', scope), undefined);
  assert.equal(run('user.missing.x', scope), undefined);
  assert.equal(run('obj.true', { obj: { true: 1 } }), 1);
  throwsAt(() => run('user[flag]', { user: {}, flag: true }), TemplateRuntimeError, 'Invalid member key of type boolean', 4);
  assert.equal(run('nothing[flag]', { flag: true }), undefined);
});

test('filters: arguments, chaining, nested expressions', () => {
  const filters = {
    add: (v, n) => v + n,
    wrap: (v, l = '[', r = ']') => l + v + r,
    count: (...a) => a.length,
  };
  assert.equal(run('1 | add(2) | add(3)', {}, filters), 6);
  assert.equal(run('"x" | wrap', {}, filters), '[x]');
  assert.equal(run('"x" | wrap()', {}, filters), '[x]');
  assert.equal(run('"x" | wrap("<", ">")', {}, filters), '<x>');
  assert.equal(run('1 + 1 | add(10)', {}, filters), 12);
  assert.equal(run('"x" | wrap(1 | add(1), "!")', {}, filters), '2x!');
  assert.equal(run('(2 | add(3)) * 2', {}, filters), 10);
  assert.equal(run('m[1 | add(1)]', { m: { 2: 'two' } }, filters), 'two');
  assert.equal(run('0 | count(1, 2, 3)', {}, filters), 4);
});

test('filter errors: unknown filter and failing filter', () => {
  throwsAt(() => run('x | nope', { x: 1 }, {}), TemplateRuntimeError, 'Unknown filter "nope"', 4);
  throwsAt(() => run('x | toString', { x: 1 }, {}), TemplateRuntimeError, 'Unknown filter "toString"', 4);
  throwsAt(() => run('(1 / 0) | nope'), TemplateRuntimeError, 'Division by zero', 3);
  const boom = new Error('kaput');
  const filters = { bad: () => { throw boom; } };
  assert.throws(() => run('1 |  bad', {}, filters), (err) => {
    assert.ok(err instanceof TemplateRuntimeError);
    assert.equal(err.message, 'Filter "bad" failed: kaput');
    assert.equal(err.pos, 5);
    assert.equal(err.cause, boom);
    return true;
  });
  const inner = new TemplateRuntimeError('inner problem', 99);
  assert.throws(() => run('1 | again', {}, { again: () => { throw inner; } }), (err) => err === inner);
  // filter arguments are evaluated after the filter is found
  throwsAt(() => run('1 | nope(1 / 0)'), TemplateRuntimeError, 'Unknown filter "nope"', 4);
});

test('lexical errors with positions and offset', () => {
  throwsAt(() => parseExpression('a = 1'), TemplateSyntaxError, 'Unexpected character "="', 2);
  throwsAt(() => parseExpression('!a'), TemplateSyntaxError, 'Unexpected character "!"', 0);
  throwsAt(() => parseExpression('x + "abc'), TemplateSyntaxError, 'Unterminated string', 4);
  throwsAt(() => parseExpression('"ab\ncd"'), TemplateSyntaxError, 'Unterminated string', 0);
  throwsAt(() => parseExpression('"a\\qb"'), TemplateSyntaxError, 'Invalid escape "\\q"', 2);
  throwsAt(() => parseExpression('a # b', 100), TemplateSyntaxError, 'Unexpected character "#"', 102);
  // the whole source is tokenized before parsing
  throwsAt(() => parseExpression('a b @'), TemplateSyntaxError, 'Unexpected character "@"', 4);
});

test('syntax errors report the offending token or the end', () => {
  throwsAt(() => parseExpression(''), TemplateSyntaxError, 'Unexpected end of expression', 0);
  throwsAt(() => parseExpression('   ', 10), TemplateSyntaxError, 'Unexpected end of expression', 13);
  throwsAt(() => parseExpression('a +'), TemplateSyntaxError, 'Unexpected end of expression', 3);
  throwsAt(() => parseExpression('a b'), TemplateSyntaxError, 'Unexpected token "b"', 2);
  throwsAt(() => parseExpression('(a'), TemplateSyntaxError, 'Unexpected end of expression', 2);
  throwsAt(() => parseExpression('a.1'), TemplateSyntaxError, 'Unexpected token "1"', 2);
  throwsAt(() => parseExpression('a | f(1,)'), TemplateSyntaxError, 'Unexpected token ")"', 8);
  throwsAt(() => parseExpression('a | "f"'), TemplateSyntaxError, 'Unexpected token ""f""', 4);
  throwsAt(() => parseExpression('a | not'), TemplateSyntaxError, 'Unexpected token "not"', 4);
  throwsAt(() => parseExpression('and'), TemplateSyntaxError, 'Unexpected token "and"', 0);
  throwsAt(() => parseExpression('a ? b'), TemplateSyntaxError, 'Unexpected end of expression', 5);
  throwsAt(() => parseExpression('x[1'), TemplateSyntaxError, 'Unexpected end of expression', 3);
  throwsAt(() => parseExpression('f(1)'), TemplateSyntaxError, 'Unexpected token "("', 1);
});

test('isTruthy', () => {
  for (const v of [false, null, undefined, 0, NaN, '', []]) assert.equal(isTruthy(v), false, String(v));
  for (const v of [true, 1, -1, 'a', '0', [0], {}, ' ']) assert.equal(isTruthy(v), true, String(v));
});

test('AST nodes carry absolute positions used by render errors', () => {
  const ast = parseExpression('items', 7);
  assert.equal(ast.pos, 7);
  const engine = createEngine();
  throwsAt(() => engine.render('{% for x in 5 %}{% endfor %}'), TemplateRuntimeError, 'Cannot iterate over number', 12);
});

test('template integration: absolute error positions and rendering', () => {
  const engine = createEngine();
  throwsAt(() => engine.render('Hi\n{{ name + }}'), TemplateSyntaxError, 'Unexpected end of expression', 13);
  throwsAt(() => engine.render('{{ }}'), TemplateSyntaxError, 'Unexpected end of expression', 3);
  throwsAt(() => engine.render('{% if a <> b %}{% endif %}'), TemplateSyntaxError, 'Unexpected token ">"', 9);
  throwsAt(() => engine.render('ab {{ x | zap }}', { x: 1 }), TemplateRuntimeError, 'Unknown filter "zap"', 10);
  assert.equal(
    engine.render('{% set total = price * qty %}{{ total > 10 ? "big" : "small" }} {{ "<b>" }}', { price: 4, qty: 3 }),
    'big &lt;b&gt;',
  );
  assert.equal(engine.render('{{ "}}" }}'), '}}');
});
