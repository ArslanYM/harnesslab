import test from 'node:test';
import assert from 'node:assert/strict';
import { parseInline, markdownToHtml } from '../src/index.js';

test('plain text is a single text node', () => {
  assert.deepEqual(parseInline('hello world'), [{ type: 'text', value: 'hello world' }]);
});

test('strong and emphasis', () => {
  assert.deepEqual(parseInline('a **b** *c*'), [
    { type: 'text', value: 'a ' },
    { type: 'strong', children: [{ type: 'text', value: 'b' }] },
    { type: 'text', value: ' ' },
    { type: 'em', children: [{ type: 'text', value: 'c' }] },
  ]);
});

test('full pipeline renders inline markup', () => {
  assert.equal(
    markdownToHtml('Use `x < y` and [docs](/docs)'),
    '<p>Use <code>x &lt; y</code> and <a href="/docs">docs</a></p>',
  );
});
