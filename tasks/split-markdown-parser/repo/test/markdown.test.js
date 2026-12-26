import test from 'node:test';
import assert from 'node:assert/strict';
import { markdownToHtml, MarkdownError } from '../src/index.js';

test('renders headings, paragraphs and inline markup', () => {
  assert.equal(
    markdownToHtml('# Title\n\nSome **bold** and *em* with `code`.'),
    '<h1>Title</h1>\n<p>Some <strong>bold</strong> and <em>em</em> with <code>code</code>.</p>',
  );
});

test('renders nested lists', () => {
  assert.equal(
    markdownToHtml('- a\n  - b\n- c'),
    '<ul>\n<li>a\n<ul>\n<li>b</li>\n</ul></li>\n<li>c</li>\n</ul>',
  );
});

test('unclosed fences are reported with their line', () => {
  assert.throws(() => markdownToHtml('text\n\n```js\ncode'), (err) =>
    err instanceof MarkdownError && err.line === 3 && err.message === 'Unclosed code fence at line 3');
});
