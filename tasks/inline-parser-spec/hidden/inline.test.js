import test from 'node:test';
import assert from 'node:assert/strict';
import { parseInline } from '../src/inline.js';
import { markdownToHtml } from '../src/index.js';

const t = (value) => ({ type: 'text', value });
const em = (...children) => ({ type: 'em', children });
const strong = (...children) => ({ type: 'strong', children });
const del = (...children) => ({ type: 'del', children });
const code = (value) => ({ type: 'code', value });
const link = (href, title, ...children) => ({ type: 'link', href, title, children });
const br = { type: 'break' };

test('empty input and merging of adjacent text', () => {
  assert.deepEqual(parseInline(''), []);
  assert.deepEqual(parseInline('a\\*b\\_c'), [t('a*b_c')]);
  assert.deepEqual(parseInline('a <b> c ] d'), [t('a <b> c ] d')]);
  assert.deepEqual(parseInline('**a\\*b**'), [strong(t('a*b'))]);
});

test('backslash escapes', () => {
  assert.deepEqual(parseInline('\\q \\\\ \\'), [t('\\q \\ \\')]);
  assert.deepEqual(parseInline('\\[not a link](u)'), [t('[not a link](u)')]);
  assert.deepEqual(parseInline('\\`x\\`'), [t('`x`')]);
  assert.deepEqual(parseInline('a\\\nb'), [t('a'), br, t('b')]);
});

test('hard and soft line breaks', () => {
  assert.deepEqual(parseInline('a  \nb'), [t('a'), br, t('b')]);
  assert.deepEqual(parseInline('a     \nb'), [t('a'), br, t('b')]);
  assert.deepEqual(parseInline('a \nb'), [t('a\nb')]);
  assert.deepEqual(parseInline('a\nb  c'), [t('a\nb  c')]);
});

test('code spans', () => {
  assert.deepEqual(parseInline('`a\\*b`'), [code('a\\*b')]);
  assert.deepEqual(parseInline('`` a`b ``'), [code('a`b')]);
  assert.deepEqual(parseInline('`  a  `'), [code(' a ')]);
  assert.deepEqual(parseInline('`  `'), [code('  ')]);
  assert.deepEqual(parseInline('`a\nb`'), [code('a b')]);
  assert.deepEqual(parseInline('`*not em*`'), [code('*not em*')]);
});

test('unmatched backtick runs are literal', () => {
  assert.deepEqual(parseInline('``a`'), [t('``a`')]);
  assert.deepEqual(parseInline('`a``b'), [t('`a``b')]);
  assert.deepEqual(parseInline('x ``` y'), [t('x ``` y')]);
});

test('autolinks', () => {
  assert.deepEqual(parseInline('see <https://e.com/a?b=1>.'), [
    t('see '), link('https://e.com/a?b=1', null, t('https://e.com/a?b=1')), t('.'),
  ]);
  assert.deepEqual(parseInline('<mailto:me@x.org>'), [link('mailto:me@x.org', null, t('mailto:me@x.org'))]);
  assert.deepEqual(parseInline('<HTTP://X.IO>'), [link('HTTP://X.IO', null, t('HTTP://X.IO'))]);
  assert.deepEqual(parseInline('<ftp://x.io> <https://> <http://a b>'), [t('<ftp://x.io> <https://> <http://a b>')]);
});

test('inline links with and without titles', () => {
  assert.deepEqual(parseInline('[a](/u)'), [link('/u', null, t('a'))]);
  assert.deepEqual(parseInline('[a]( /u   "The title" )'), [link('/u', 'The title', t('a'))]);
  assert.deepEqual(parseInline('[a]()'), [link('', null, t('a'))]);
  assert.deepEqual(parseInline('[*b* `c`](x)'), [link('x', null, em(t('b')), t(' '), code('c'))]);
});

test('link text brackets, escapes and code spans', () => {
  assert.deepEqual(parseInline('[a [b] c](u)'), [link('u', null, t('a [b] c'))]);
  assert.deepEqual(parseInline('[a\\]b](u)'), [link('u', null, t('a]b'))]);
  assert.deepEqual(parseInline('[`]`](u)'), [link('u', null, code(']'))]);
});

test('no links or autolinks inside link text', () => {
  assert.deepEqual(parseInline('[a [b](c)](d)'), [link('d', null, t('a [b](c)'))]);
  assert.deepEqual(parseInline('[<https://a.b>](u)'), [link('u', null, t('<https://a.b>'))]);
});

test('failed links leave the bracket as text', () => {
  assert.deepEqual(parseInline('[a] (u)'), [t('[a] (u)')]);
  assert.deepEqual(parseInline('[a](u "t)'), [t('[a](u "t)')]);
  assert.deepEqual(parseInline('[a](u v)'), [t('[a](u v)')]);
  assert.deepEqual(parseInline('[a [b](u)'), [t('[a '), link('u', null, t('b'))]);
  assert.deepEqual(parseInline('[a](b\nc)'), [t('[a](b\nc)')]);
});

test('delimiters need a non-whitespace neighbour', () => {
  assert.deepEqual(parseInline('* a*'), [t('* a*')]);
  assert.deepEqual(parseInline('*a *'), [t('*a *')]);
  assert.deepEqual(parseInline('2 * 3 * 4'), [t('2 * 3 * 4')]);
  assert.deepEqual(parseInline('*a *b* c*'), [em(t('a '), em(t('b')), t(' c'))]);
});

test('strong, em and del nesting', () => {
  assert.deepEqual(parseInline('***a***'), [strong(em(t('a')))]);
  assert.deepEqual(parseInline('*a **b** c*'), [em(t('a '), strong(t('b')), t(' c'))]);
  assert.deepEqual(parseInline('~~a **b**~~'), [del(t('a '), strong(t('b')))]);
  assert.deepEqual(parseInline('~a~ ~~~b~~'), [t('~a~ '), del(t('~b'))]);
});

test('only the innermost delimiter can close', () => {
  assert.deepEqual(parseInline('*a **b* c**'), [t('*a '), strong(t('b* c'))]);
  assert.deepEqual(parseInline('**a *b**'), [t('**a '), em(t('b')), t('*')]);
});

test('unclosed and empty delimiters are literal', () => {
  assert.deepEqual(parseInline('****'), [t('****')]);
  assert.deepEqual(parseInline('**a*'), [t('**a*')]);
  assert.deepEqual(parseInline('~~a'), [t('~~a')]);
  assert.deepEqual(parseInline('*[a*](u)'), [t('*'), link('u', null, t('a*'))]);
});

test('full pipeline', () => {
  assert.equal(markdownToHtml('# A *b* \\#'), '<h1>A <em>b</em> #</h1>');
  assert.equal(markdownToHtml('x  \ny\nz'), '<p>x<br>\ny\nz</p>');
  assert.equal(
    markdownToHtml('[go](javascript:x "a\'b") <https://a.io/?q=<>'),
    '<p><a href="#" title="a&#39;b">go</a> &lt;https://a.io/?q=&lt;&gt;</p>',
  );
});
