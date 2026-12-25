import test from 'node:test';
import assert from 'node:assert/strict';
import { globMatch } from '../src/glob.js';

test('literal patterns match the whole path', () => {
  assert.equal(globMatch('src/index.js', 'src/index.js'), true);
  assert.equal(globMatch('src/index.js', 'src/index.jsx'), false);
});
test('* matches within one segment', () => {
  assert.equal(globMatch('*.js', 'app.js'), true);
  assert.equal(globMatch('*.js', 'lib/app.js'), false);
});
test('? matches one character', () => {
  assert.equal(globMatch('file?.txt', 'file1.txt'), true);
  assert.equal(globMatch('file?.txt', 'file10.txt'), false);
});
