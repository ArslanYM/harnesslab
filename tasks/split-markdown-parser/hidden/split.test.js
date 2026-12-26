import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as markdown from '../src/markdown.js';
import { MarkdownError as ErrorsMarkdownError } from '../src/errors.js';
import { tokenize, expandTabs } from '../src/lexer.js';
import { parseInline } from '../src/inline.js';
import { parseBlocks, DEFAULT_MAX_DEPTH } from '../src/blocks.js';
import { markdownToHtml, MarkdownError as IndexMarkdownError } from '../src/index.js';

const source = (file) => readFile(new URL(`../src/${file}`, import.meta.url), 'utf8');

const isDepthError = (line) => (err) =>
  err instanceof ErrorsMarkdownError
  && err.line === line
  && err.message === `Maximum nesting depth exceeded at line ${line}`;

test('MarkdownError is one shared class', () => {
  assert.equal(markdown.MarkdownError, ErrorsMarkdownError);
  assert.equal(IndexMarkdownError, ErrorsMarkdownError);
  const err = new ErrorsMarkdownError('Boom', 7);
  assert.ok(err instanceof Error);
  assert.equal(err.name, 'MarkdownError');
  assert.equal(err.line, 7);
  assert.equal(err.message, 'Boom at line 7');
});

test('markdown.js re-exports the very same functions', () => {
  assert.equal(markdown.tokenize, tokenize);
  assert.equal(markdown.expandTabs, expandTabs);
  assert.equal(markdown.parseInline, parseInline);
  assert.equal(markdown.parseBlocks, parseBlocks);
  assert.equal(markdown.DEFAULT_MAX_DEPTH, 8);
  assert.equal(DEFAULT_MAX_DEPTH, 8);
  assert.equal(typeof markdown.parse, 'function');
});

test('tokenize produces the same tokens', () => {
  assert.deepEqual(tokenize('# Hi #\n\n- a\n  b\n10) x\n> q\n```py\ncode\n```\n---\ntext  '), [
    { type: 'heading', level: 1, text: 'Hi', raw: '# Hi #', indent: 0, line: 1 },
    { type: 'blank', raw: '', indent: 0, line: 2 },
    { type: 'item', ordered: false, start: null, marker: '-', indent: 0, contentIndent: 2, text: 'a', raw: '- a', line: 3 },
    { type: 'text', text: 'b', raw: '  b', indent: 2, line: 4 },
    { type: 'item', ordered: true, start: 10, marker: '10)', indent: 0, contentIndent: 4, text: 'x', raw: '10) x', line: 5 },
    { type: 'quote', text: 'q', raw: '> q', indent: 0, line: 6 },
    { type: 'code', lang: 'py', value: 'code', raw: '```py', indent: 0, line: 7 },
    { type: 'hr', raw: '---', indent: 0, line: 10 },
    { type: 'text', text: 'text  ', raw: 'text  ', indent: 0, line: 11 },
  ]);
  assert.equal(expandTabs('a\tb'), 'a   b');
  assert.equal(expandTabs('\t-\tx'), '    -   x');
});

test('tokenize numbers lines from firstLine', () => {
  assert.deepEqual(tokenize('x\n\ny', 10).map((t) => t.line), [10, 11, 12]);
  assert.deepEqual(tokenize('x\ny').map((t) => t.line), [1, 2]);
  assert.throws(() => tokenize('a\n```', 5), (err) =>
    err instanceof ErrorsMarkdownError && err.line === 6 && err.message === 'Unclosed code fence at line 6');
  assert.throws(() => tokenize('```'), (err) => err instanceof ErrorsMarkdownError && err.line === 1);
});

test('parseInline behaves exactly as before', () => {
  const t = (value) => ({ type: 'text', value });
  assert.deepEqual(parseInline('_a_ and __b__'), [
    { type: 'em', children: [t('a')] }, t(' and '), { type: 'strong', children: [t('b')] },
  ]);
  assert.deepEqual(parseInline('**a *b* c**'), [
    { type: 'strong', children: [t('a '), { type: 'em', children: [t('b')] }, t(' c')] },
  ]);
  assert.deepEqual(parseInline('[a *b*](/u "T") [c](d e)'), [
    { type: 'link', href: '/u', title: 'T', children: [t('a '), { type: 'em', children: [t('b')] }] },
    t(' [c](d e)'),
  ]);
  assert.deepEqual(parseInline('x\\\ny  \nz'), [t('x'), { type: 'break' }, t('y'), { type: 'break' }, t('z')]);
  assert.deepEqual(parseInline('a ** b ** c'), [t('a ** b ** c')]);
  assert.deepEqual(parseInline('`a` `` b'), [{ type: 'code', value: 'a' }, t(' `` b')]);
  assert.deepEqual(parseInline('\\*x\\* \\q'), [t('*x* \\q')]);
  assert.deepEqual(parseInline('*a\\*b*'), [{ type: 'em', children: [t('a*b')] }]);
  assert.deepEqual(parseInline('[a](b) <x>', false), [t('[a](b) <x>')]);
});

test('parseBlocks takes an explicit { depth, maxDepth } context', () => {
  assert.deepEqual(parseBlocks(tokenize('> a')), [
    { type: 'blockquote', children: [{ type: 'paragraph', children: [{ type: 'text', value: 'a' }] }] },
  ]);
  assert.throws(() => parseBlocks(tokenize('> - a'), { depth: 0, maxDepth: 1 }), isDepthError(1));
  assert.throws(() => parseBlocks(tokenize('para\n\n> a', 3), { depth: 1, maxDepth: 1 }), isDepthError(5));
  assert.deepEqual(parseBlocks(tokenize('just text'), { depth: 1, maxDepth: 1 }), [
    { type: 'paragraph', children: [{ type: 'text', value: 'just text' }] },
  ]);
  assert.equal(parseBlocks(tokenize('> > a'), { depth: 0, maxDepth: 2 }).length, 1);
});

test('parse keeps the same AST', () => {
  const p = (text) => ({ type: 'paragraph', children: [{ type: 'text', value: text }] });
  assert.deepEqual(markdown.parse('> - a\n>\n>   b\n> - c\n\n3. x\n4. y\n\n* * *\n~~~\nraw *x*\n~~~\n## T ##'), {
    type: 'document',
    children: [
      {
        type: 'blockquote',
        children: [{
          type: 'list', ordered: false, start: null, tight: false,
          items: [{ type: 'item', children: [p('a'), p('b')] }, { type: 'item', children: [p('c')] }],
        }],
      },
      {
        type: 'list', ordered: true, start: 3, tight: true,
        items: [{ type: 'item', children: [p('x')] }, { type: 'item', children: [p('y')] }],
      },
      { type: 'hr' },
      { type: 'code', lang: null, value: 'raw *x*' },
      { type: 'heading', level: 2, children: [{ type: 'text', value: 'T' }] },
    ],
  });
});

test('parse errors keep their classes, messages and original line numbers', () => {
  assert.throws(() => markdown.parse('- a\n\n  > b\n  > - c', { maxDepth: 2 }), isDepthError(4));
  assert.throws(() => markdown.parse('- a\n\n  ```\n  x'), (err) =>
    err instanceof ErrorsMarkdownError && err.line === 3 && err.message === 'Unclosed code fence at line 3');
  assert.throws(() => markdown.parse('> > > > > > > > > deep'), isDepthError(1));
  assert.throws(() => markdown.parse('x', { maxDepth: -1 }), (err) =>
    err instanceof TypeError && err.message === 'maxDepth must be a non-negative integer, got -1');
  assert.throws(() => markdown.parse('x', { maxDepth: 1.5 }), TypeError);
});

test('state does not leak between calls', () => {
  assert.throws(() => markdown.parse('- a\n  - b\n    - c', { maxDepth: 2 }), isDepthError(3));
  assert.equal(markdown.parse('- a\n  - b\n    - c').children.length, 1);
  assert.throws(() => markdown.parse('x\n- a\n\n  ```'), (err) => err.line === 4);
  assert.throws(() => markdown.parse('```'), (err) => err.line === 1);
  assert.deepEqual(tokenize('a').map((t) => t.line), [1]);
});

test('rendered HTML is unchanged', () => {
  assert.equal(
    markdownToHtml('> - a\n>\n>   b\n> - c\n\n3. x\n4. y\n\n* * *\n~~~\nraw <x>\n~~~\n## T ##\n[l](javascript:x "t")', { toc: true }),
    [
      '<nav>', '<ul>', '<li><a href="#t">T</a></li>', '</ul>', '</nav>',
      '<blockquote>', '<ul>', '<li>', '<p>a</p>', '<p>b</p>', '</li>', '<li>', '<p>c</p>', '</li>', '</ul>', '</blockquote>',
      '<ol start="3">', '<li>x</li>', '<li>y</li>', '</ol>',
      '<hr>',
      '<pre><code>raw &lt;x&gt;', '</code></pre>',
      '<h2 id="t">T</h2>',
      '<p><a href="#" title="t">l</a></p>',
    ].join('\n'),
  );
});

test('markdown.js no longer contains the moved code', async () => {
  const src = await source('markdown.js');
  assert.doesNotMatch(src, /class\s+MarkdownError\b/);
  assert.doesNotMatch(src, /function\s+(tokenize|expandTabs|parseInline|parseBlocks|findCloser|collectItem|listItemToken)\b/);
  assert.doesNotMatch(src, /_RE\s*=/);
});

test('no shared mutable module state and no imports back into markdown.js', async () => {
  for (const file of ['markdown.js', 'errors.js', 'lexer.js', 'inline.js', 'blocks.js']) {
    const src = await source(file);
    assert.doesNotMatch(src, /^let\s/m, `${file} must not have module-level let`);
    if (file !== 'markdown.js') {
      assert.doesNotMatch(src, /from\s+['"]\.\/(markdown|index)(\.js)?['"]/, `${file} must not import markdown.js or index.js`);
    }
  }
});
