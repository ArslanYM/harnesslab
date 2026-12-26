import test from 'node:test';
import assert from 'node:assert/strict';
import { markdownToHtml, parseDocument } from '../src/index.js';

const h = (src, options) => markdownToHtml(src, options);

test('paragraph text is escaped once', () => {
  assert.equal(h('a < b & c > "d"'), '<p>a &lt; b &amp; c &gt; &quot;d&quot;</p>');
});

test('text that looks like an entity is not special', () => {
  assert.equal(h('Write &lt; for < and &amp; for &'), '<p>Write &amp;lt; for &lt; and &amp;amp; for &amp;</p>');
  assert.equal(h('\\<b\\> &quot;'), '<p>&lt;b&gt; &amp;quot;</p>');
  assert.equal(h('## Tom &amp; Jerry'), '<h2>Tom &amp;amp; Jerry</h2>');
});

test('inline code is escaped once', () => {
  assert.equal(
    h('`&amp;` and `<a href="x">`'),
    '<p><code>&amp;amp;</code> and <code>&lt;a href=&quot;x&quot;&gt;</code></p>',
  );
});

test('code blocks escape markup and entities once', () => {
  assert.equal(
    h('```html\n<p class="x">&copy; & </p>\n```'),
    '<pre><code class="language-html">&lt;p class=&quot;x&quot;&gt;&amp;copy; &amp; &lt;/p&gt;\n</code></pre>',
  );
});

test('attributes: href, title and autolinks', () => {
  assert.equal(h('[q](/s?a=1&b=2)'), '<p><a href="/s?a=1&amp;b=2">q</a></p>');
  assert.equal(h('[x](/u "it\'s <b> &amp;")'), '<p><a href="/u" title="it&#39;s &lt;b&gt; &amp;amp;">x</a></p>');
  assert.equal(
    h('<https://x.io/?a=1&b=2>'),
    '<p><a href="https://x.io/?a=1&amp;b=2">https://x.io/?a=1&amp;b=2</a></p>',
  );
});

test('table of contents and heading ids are escaped once', () => {
  assert.equal(
    h('# A & <B>', { toc: true }),
    '<nav>\n<ul>\n<li><a href="#a-b">A &amp; &lt;B&gt;</a></li>\n</ul>\n</nav>\n<h1 id="a-b">A &amp; &lt;B&gt;</h1>',
  );
});

test('fenced code inside an ordered list item', () => {
  assert.equal(
    h('1. a\n\n   ```\n   x < y\n   ```'),
    '<ol>\n<li>\n<p>a</p>\n<pre><code>x &lt; y\n</code></pre>\n</li>\n</ol>',
  );
  assert.equal(
    h('10) a\n\n    ```sh\n    ls\n    ```'),
    '<ol start="10">\n<li>\n<p>a</p>\n<pre><code class="language-sh">ls\n</code></pre>\n</li>\n</ol>',
  );
});

test('blockquote and heading inside an ordered list item', () => {
  assert.equal(
    h('1. a\n\n   > q'),
    '<ol>\n<li>\n<p>a</p>\n<blockquote>\n<p>q</p>\n</blockquote>\n</li>\n</ol>',
  );
  assert.equal(h('2. a\n   # T'), '<ol start="2">\n<li>a\n<h1>T</h1></li>\n</ol>');
});

test('lines indented less than the content column end an ordered item', () => {
  assert.equal(h('1. a\n  b'), '<ol>\n<li>a</li>\n</ol>\n<p>b</p>');
  assert.equal(h('1. a\n  2. b'), '<ol>\n<li>a</li>\n<li>b</li>\n</ol>');
  const doc = parseDocument('1. a\n  2. b\n     - c');
  assert.equal(doc.children.length, 1);
  assert.equal(doc.children[0].items.length, 2);
  assert.equal(doc.children[0].items[1].children[1].type, 'list');
});

test('bullet lists keep working', () => {
  assert.equal(
    h('- a\n\n  ```\n  x\n  ```\n- b'),
    '<ul>\n<li>\n<p>a</p>\n<pre><code>x\n</code></pre>\n</li>\n<li>\n<p>b</p>\n</li>\n</ul>',
  );
  assert.equal(h('* a\n * b'), '<ul>\n<li>a</li>\n<li>b</li>\n</ul>');
});
