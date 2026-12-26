import test from 'node:test';
import assert from 'node:assert/strict';
import { createEngine } from '../src/index.js';

test('outputs variables, member access and arithmetic', () => {
  const engine = createEngine();
  assert.equal(
    engine.render('{{ user.name }} has {{ user.points * 2 + 1 }} points', { user: { name: 'Ada', points: 20 } }),
    'Ada has 41 points',
  );
});

test('filters with arguments', () => {
  const engine = createEngine();
  assert.equal(engine.render('{{ title | upper | truncate(6, "~") }}', { title: 'hello world' }), 'HELLO~');
});

test('if / for use the expression language', () => {
  const engine = createEngine();
  const out = engine.render(
    '{% for n in nums %}{% if n % 2 == 0 and n > 2 %}[{{ n }}]{% endif %}{% endfor %}',
    { nums: [1, 2, 3, 4, 5, 6] },
  );
  assert.equal(out, '[4][6]');
});
