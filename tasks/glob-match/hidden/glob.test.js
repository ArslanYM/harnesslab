import test from 'node:test';
import assert from 'node:assert/strict';
import { globMatch } from '../src/glob.js';
import { isIgnored } from '../src/ignore.js';

test('* and ? never cross a slash', () => {
  assert.equal(globMatch('src/*.js', 'src/a.js'), true);
  assert.equal(globMatch('src/*.js', 'src/lib/a.js'), false);
  assert.equal(globMatch('src/*', 'src/'), true);
  assert.equal(globMatch('a?b', 'a/b'), false);
  assert.equal(globMatch('*', ''), true);
});
test('regex metacharacters are literal', () => {
  assert.equal(globMatch('file.js', 'fileXjs'), false);
  assert.equal(globMatch('a+b(1)$.txt', 'a+b(1)$.txt'), true);
  assert.equal(globMatch('{a,b}|^c', '{a,b}|^c'), true);
  assert.equal(globMatch('a+b', 'aab'), false);
});
test('matching is case-sensitive and anchored', () => {
  assert.equal(globMatch('*.JS', 'a.js'), false);
  assert.equal(globMatch('a.js', 'xa.js'), false);
  assert.equal(globMatch('a', 'ab'), false);
});
test('** matches zero or more segments', () => {
  assert.equal(globMatch('a/**/b', 'a/b'), true);
  assert.equal(globMatch('a/**/b', 'a/x/b'), true);
  assert.equal(globMatch('a/**/b', 'a/x/y/b'), true);
  assert.equal(globMatch('a/**/b', 'a/x/y/c'), false);
  assert.equal(globMatch('**/x', 'x'), true);
  assert.equal(globMatch('**/x', 'd/e/x'), true);
  assert.equal(globMatch('**/*.js', 'deep/er/file.js'), true);
});
test('dir/** matches contents but not the directory itself', () => {
  assert.equal(globMatch('src/**', 'src/a'), true);
  assert.equal(globMatch('src/**', 'src/a/b'), true);
  assert.equal(globMatch('src/**', 'src'), false);
  assert.equal(globMatch('src/**', 'lib/a'), false);
});
test('** inside a segment behaves like *', () => {
  assert.equal(globMatch('a**b', 'axyzb'), true);
  assert.equal(globMatch('a**b', 'ax/yb'), false);
});
test('character classes: lists, ranges, negation, never slash', () => {
  assert.equal(globMatch('file[abc].txt', 'fileb.txt'), true);
  assert.equal(globMatch('file[abc].txt', 'filed.txt'), false);
  assert.equal(globMatch('v[0-9][0-9]', 'v42'), true);
  assert.equal(globMatch('v[0-9]', 'vx'), false);
  assert.equal(globMatch('[!abc]x', 'dx'), true);
  assert.equal(globMatch('[!abc]x', 'ax'), false);
  assert.equal(globMatch('a[!x]b', 'a/b'), false);
});
test('unclosed [ throws SyntaxError', () => {
  assert.throws(() => globMatch('file[abc', 'filea'), SyntaxError);
});
test('dotfiles need a literal leading dot', () => {
  assert.equal(globMatch('*.js', '.eslintrc.js'), false);
  assert.equal(globMatch('?env', '.env'), false);
  assert.equal(globMatch('[.]env', '.env'), false);
  assert.equal(globMatch('.*', '.env'), true);
  assert.equal(globMatch('.env', '.env'), true);
  assert.equal(globMatch('**/*.js', '.config/a.js'), false);
  assert.equal(globMatch('**/*.js', 'src/.hidden.js'), false);
  assert.equal(globMatch('src/**', 'src/.cache/x'), false);
  assert.equal(globMatch('**/.cache/x', 'a/.cache/x'), true);
});
test('isIgnored uses globMatch', () => {
  const patterns = ['node_modules/**', '*.log', '.env'];
  assert.equal(isIgnored('node_modules/pkg/index.js', patterns), true);
  assert.equal(isIgnored('./debug.log', patterns), true);
  assert.equal(isIgnored('.env', patterns), true);
  assert.equal(isIgnored('src/debug.log', patterns), false);
});
