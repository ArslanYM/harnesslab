import test from 'node:test';
import assert from 'node:assert/strict';
import { markdownToHtml } from '../src/index.js';

test('code blocks are escaped once', () => {
  assert.equal(
    markdownToHtml('```js\nif (a < b) return;\n```'),
    '<pre><code class="language-js">if (a &lt; b) return;\n</code></pre>',
  );
});

test('link titles are escaped once', () => {
  assert.equal(
    markdownToHtml('[docs](/docs "a <b> c")'),
    '<p><a href="/docs" title="a &lt;b&gt; c">docs</a></p>',
  );
});

test('nested bullet lists', () => {
  assert.equal(
    markdownToHtml('- a\n  - b\n- c'),
    '<ul>\n<li>a\n<ul>\n<li>b</li>\n</ul></li>\n<li>c</li>\n</ul>',
  );
});
