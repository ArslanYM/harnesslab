import test from 'node:test';
import assert from 'node:assert/strict';
import { Liquid, LiquidSyntaxError } from '../src/index.js';

test('renders outputs, filters and loops', () => {
  const engine = new Liquid();
  const out = engine.parseAndRender(
    '{% for p in products limit: 2 %}{{ forloop.index }}. {{ p.title | upcase }}{% unless forloop.last %}, {% endunless %}{% endfor %}',
    { products: [{ title: 'tea' }, { title: 'cake' }, { title: 'jam' }] },
  );
  assert.equal(out, '1. TEA, 2. CAKE');
});

test('includes partials and assigns', () => {
  const engine = new Liquid({ partials: { greeting: 'Hello {{ name }}!' } });
  assert.equal(engine.parseAndRender('{% assign name = "Ada" | capitalize %}{% include "greeting" %}'), 'Hello Ada!');
});

test('syntax errors carry line and column', () => {
  const engine = new Liquid();
  assert.throws(() => engine.parse('ok\n  {% endif %}'), (err) => {
    assert.ok(err instanceof LiquidSyntaxError);
    assert.equal(err.message, 'Unexpected tag "endif" (line 2, column 3)');
    return true;
  });
});
