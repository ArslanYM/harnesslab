import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as facade from '../src/liquid.js';
import * as errors from '../src/liquid/errors.js';
import * as lexer from '../src/liquid/lexer.js';
import * as expression from '../src/liquid/expression.js';
import * as parser from '../src/liquid/parser.js';
import * as render from '../src/liquid/render.js';
import { standardFilters } from '../src/filters.js';
import { formatLiquidError } from '../src/report.js';
import * as index from '../src/index.js';

const { Liquid } = facade;
const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('new modules export the required bindings', () => {
  for (const name of ['LiquidError', 'LiquidSyntaxError', 'LiquidRenderError', 'lineColumn']) {
    assert.equal(typeof errors[name], 'function', `errors.${name}`);
  }
  for (const name of ['tokenize', 'readQuoted']) assert.equal(typeof lexer[name], 'function', `lexer.${name}`);
  for (const name of ['parseFilteredValue', 'parseCondition', 'evaluate', 'evaluateFiltered', 'evaluateCondition', 'isTruthy']) {
    assert.equal(typeof expression[name], 'function', `expression.${name}`);
  }
  assert.equal(typeof expression.EMPTY, 'symbol');
  assert.equal(typeof parser.parse, 'function');
  assert.equal(typeof render.renderTemplate, 'function');
});

test('src/liquid.js re-exports the very same bindings', () => {
  assert.equal(facade.LiquidError, errors.LiquidError);
  assert.equal(facade.LiquidSyntaxError, errors.LiquidSyntaxError);
  assert.equal(facade.LiquidRenderError, errors.LiquidRenderError);
  assert.equal(facade.tokenize, lexer.tokenize);
  assert.equal(facade.parse, parser.parse);
  assert.equal(typeof facade.Liquid, 'function');
  assert.equal(index.Liquid, facade.Liquid);
  assert.equal(index.LiquidError, errors.LiquidError);
  assert.ok(new errors.LiquidSyntaxError('x', '', 0) instanceof errors.LiquidError);
});

test('src/liquid.js no longer defines the moved code; new modules do not import it', () => {
  const facadeSrc = src('../src/liquid.js');
  for (const re of [
    /class\s+LiquidError/, /class\s+LiquidSyntaxError/, /class\s+LiquidRenderError/,
    /function\s+(lineColumn|readQuoted|tokenize|tokenizeMarkup|parseValue|parseFilteredValue|parseCondition|evaluate|evaluateFiltered|evaluateCondition|isTruthy|parse|parseNodes|renderTemplate|renderNodes|renderFor|renderInclude)\s*\(/,
    /templateCounter/,
  ]) {
    assert.doesNotMatch(facadeSrc, re);
  }
  assert.match(facadeSrc, /class\s+Liquid\b/);
  for (const f of ['errors', 'lexer', 'expression', 'parser', 'render']) {
    assert.doesNotMatch(src(`../src/liquid/${f}.js`), /liquid\.js/, `${f}.js must not import src/liquid.js`);
  }
});

test('errors: lineColumn and error classes behave as before', () => {
  assert.deepEqual(errors.lineColumn('ab\ncd\nef', 4), { line: 2, column: 2 });
  assert.deepEqual(errors.lineColumn('ab', 99), { line: 1, column: 3 });
  assert.deepEqual(errors.lineColumn('ab', -5), { line: 1, column: 1 });
  const e = new errors.LiquidRenderError('Boom', 'x\ny', 2);
  assert.equal(e.message, 'Boom (line 2, column 1)');
  assert.equal(e.name, 'LiquidRenderError');
  assert.equal(e.reason, 'Boom');
  assert.equal(e.offset, 2);
  assert.ok(e instanceof errors.LiquidError);
});

test('lexer: tokenize output and readQuoted are unchanged', () => {
  assert.deepEqual(lexer.tokenize('a {{- x | f: 1 -}}\n b{% raw %}{{ y }}{% endraw %} {%- if z %}'), [
    { type: 'text', value: 'a', start: 0, end: 1 },
    { type: 'output', markup: ' x | f: 1 ', markupStart: 5, start: 2, end: 18 },
    { type: 'text', value: 'b', start: 20, end: 21 },
    { type: 'text', value: '{{ y }}', start: 30, end: 37 },
    { type: 'tag', name: 'if', args: 'z', argsStart: 57, start: 50, end: 61 },
  ]);
  assert.deepEqual(lexer.tokenize('{{ "}}" }}x'), [
    { type: 'output', markup: ' "}}" ', markupStart: 2, start: 0, end: 10 },
    { type: 'text', value: 'x', start: 10, end: 11 },
  ]);
  assert.equal(lexer.readQuoted('say "hi" now', 4), 8);
  assert.equal(lexer.readQuoted("'open", 0), -1);
  assert.throws(() => lexer.tokenize('x\n{% if a'), (err) => {
    assert.ok(err instanceof errors.LiquidSyntaxError);
    assert.equal(err.message, 'Unclosed tag "{%" (line 2, column 1)');
    return true;
  });
});

test('expression parsing produces the same ASTs', () => {
  assert.deepEqual(expression.parseFilteredValue('user.tags[0] | join: ", "', 10, 'x'.repeat(40)), {
    type: 'filtered',
    value: {
      type: 'path',
      root: 'user',
      segments: [
        { type: 'literal', value: 'tags', offset: 15 },
        { type: 'literal', value: 0, offset: 20 },
      ],
      offset: 10,
    },
    filters: [{ name: 'join', args: [{ type: 'literal', value: ', ', offset: 31 }], offset: 25 }],
    offset: 10,
  });
  const cond = expression.parseCondition('a or b and c', 0, '');
  assert.equal(cond.type, 'logical');
  assert.equal(cond.op, 'or');
  assert.equal(cond.right.type, 'logical');
  assert.equal(cond.right.op, 'and');
  assert.deepEqual(cond.left, { type: 'comparison', op: null, left: { type: 'path', root: 'a', segments: [], offset: 0 }, right: null, offset: 0 });
  assert.throws(() => expression.parseFilteredValue('a | ', 3, 'abc    '), (err) => {
    assert.ok(err instanceof errors.LiquidSyntaxError);
    assert.equal(err.reason, 'Unexpected end of markup');
    assert.equal(err.offset, 7);
    return true;
  });
});

test('expression evaluation with a context object', () => {
  const ctx = { scopes: [{ a: { list: [1, 2, 3] }, s: 'hey' }, { s: 'inner' }], filters: standardFilters, source: '' };
  const ev = (m) => expression.evaluate(expression.parseFilteredValue(m, 0, m), ctx);
  assert.equal(ev('a.list.size'), 3);
  assert.equal(ev('a.list[-1]'), 3);
  assert.equal(ev('a.list.first | plus: 10'), 11);
  assert.equal(ev('s | upcase'), 'INNER');
  assert.deepEqual(ev('(1..4)'), [1, 2, 3, 4]);
  assert.equal(expression.evaluate(expression.parseFilteredValue('empty', 0, ''), ctx), expression.EMPTY);
  const cond = (m) => expression.evaluateCondition(expression.parseCondition(m, 0, m), ctx);
  assert.equal(cond('a.list contains 2'), true);
  assert.equal(cond('missing == empty or s == "inner"'), true);
  assert.equal(cond('a.list != empty and 0'), true);
  assert.equal(expression.isTruthy(0), true);
  assert.equal(expression.isTruthy(null), false);
});

test('renderTemplate renders a parsed template with an env', () => {
  const partials = { p: parser.parse('[{{ x }}]') };
  const out = render.renderTemplate(
    parser.parse('{% for x in (1..3) %}{% include "p" %}{% endfor %}|{{ nope | default: "d" }}'),
    {},
    { filters: standardFilters, loadPartial: (name) => partials[name] },
  );
  assert.equal(out, '[1][2][3]|d');
});

test('the template id counter is shared by parse() and Liquid#parse()', () => {
  const a = parser.parse('one');
  const engine = new Liquid();
  const b = engine.parse('two-' + Math.random());
  const c = facade.parse('three');
  assert.equal(b.id, a.id + 1);
  assert.equal(c.id, b.id + 1);
  assert.equal(engine.parse(b.source), b, 'Liquid#parse still caches by source');
});

test('the empty keyword renders and iterates consistently', () => {
  const engine = new Liquid();
  assert.equal(engine.parseAndRender('[{{ empty }}]'), '[]');
  assert.equal(engine.parseAndRender('{% for x in empty %}x{% else %}none{% endfor %}'), 'none');
  assert.equal(engine.parseAndRender('{% if list == empty %}E{% endif %}', { list: [] }), 'E');
  assert.equal(engine.parseAndRender('{% if empty %}T{% else %}F{% endif %}'), 'F');
});

test('Liquid end-to-end behaviour is unchanged', () => {
  const engine = new Liquid({ partials: { row: '{{ forloop.index }}:{{ item }};', loop: '{% include "loop" %}' } });
  assert.equal(
    engine.parseAndRender('{% for item in list offset: 1 reversed %}{% if item == 3 %}{% continue %}{% endif %}{% if item == 5 %}{% break %}{% endif %}{% include "row" %}{% endfor %}', { list: [1, 2, 3, 4, 5, 6] }),
    '1:6;',
  );
  assert.equal(
    engine.parseAndRender('{% capture msg %}{% case n %}{% when 1, 2 %}low{% when 3 or 4 %}mid{% else %}high{% endcase %}{% endcapture %}<{{ msg }}>', { n: 4 }),
    '<mid>',
  );
  assert.equal(engine.parseAndRender('{% for i in (1..3) %}{% assign last = i %}{% endfor %}{{ last }}'), '3');
  assert.equal(engine.parseAndRender('{%- comment -%} hidden {% if %} {%- endcomment -%} ok'), 'ok');
  engine.registerFilter('shout', (v) => `${v}!`);
  assert.equal(engine.parseAndRender('{{ "hi" | shout }}'), 'hi!');
  assert.equal(new Liquid().filters.shout, undefined);
  assert.throws(() => engine.parseAndRender('{% include "loop" %}'), (err) => {
    assert.ok(err instanceof errors.LiquidRenderError);
    assert.equal(err.reason, 'Include depth limit exceeded (10)');
    return true;
  });
});

test('render and syntax errors keep their messages and positions', () => {
  const engine = new Liquid({ partials: { bad: 'x\n {{ a | nope }}' } });
  const check = (fn, Cls, message) =>
    assert.throws(fn, (err) => {
      assert.ok(err instanceof Cls, `${err && err.name}: ${err && err.message}`);
      assert.equal(err.message, message);
      return true;
    });
  check(() => engine.parseAndRender('{% include "bad" %}'), errors.LiquidRenderError, 'Unknown filter "nope" (line 2, column 9)');
  check(() => engine.parseAndRender('ab {% include "missing" %}'), errors.LiquidRenderError, 'Cannot include "missing": Partial "missing" not found (line 1, column 4)');
  check(() => engine.parseAndRender('{% if a > "b" %}{% endif %}', { a: 1 }), errors.LiquidRenderError, 'Cannot compare number with string (line 1, column 9)');
  check(() => engine.parseAndRender('{% for x in n %}{% endfor %}', { n: 5 }), errors.LiquidRenderError, 'Cannot iterate over number (line 1, column 13)');
  check(() => engine.parseAndRender('{{ 1 | divided_by: 0 }}'), errors.LiquidRenderError, 'Filter "divided_by": divided_by: division by zero (line 1, column 8)');
  check(() => engine.parse('\n\n  {% if x %}open'), errors.LiquidSyntaxError, 'Unclosed block "if" (line 3, column 3)');
  check(() => engine.parse('{% frobnicate %}'), errors.LiquidSyntaxError, 'Unknown tag "frobnicate" (line 1, column 1)');
  check(() => engine.parse('{{ a ! b }}'), errors.LiquidSyntaxError, 'Unexpected character "!" (line 1, column 6)');
  check(() => engine.parse('{% for x in xs limit 2 %}{% endfor %}'), errors.LiquidSyntaxError, 'Unexpected "2" (line 1, column 22)');
});

test('report.js still formats errors from the split modules', () => {
  const source = 'ok\n{% endfor %}';
  let caught;
  try {
    new Liquid().parse(source);
  } catch (err) {
    caught = err;
  }
  assert.equal(
    formatLiquidError(caught, source, 'page.liquid'),
    'page.liquid:2:1: LiquidSyntaxError: Unexpected tag "endfor"\n  2 | {% endfor %}\n    | ^',
  );
});
