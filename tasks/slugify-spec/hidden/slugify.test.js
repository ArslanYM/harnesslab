import test from 'node:test';
import assert from 'node:assert/strict';
import { slugify } from '../src/slugify.js';
import { postUrl } from '../src/posts.js';

test('throws TypeError for non-strings', () => {
  assert.throws(() => slugify(42), TypeError);
  assert.throws(() => slugify(null), TypeError);
});
test('NFKD diacritics and compatibility characters', () => {
  assert.equal(slugify('Ångström Café'), 'angstrom-cafe');
  assert.equal(slugify('ﬁne Ｔｕｎｅ'), 'fine-tune');
});
test('& becomes the word and', () => {
  assert.equal(slugify('Tom & Jerry'), 'tom-and-jerry');
  assert.equal(slugify('R&D'), 'r-and-d');
  assert.equal(slugify('&'), 'and');
});
test('collapses separators and trims', () => {
  assert.equal(slugify('  --Hello,   World!!--  '), 'hello-world');
  assert.equal(slugify('snake_case and-dash'), 'snake-case-and-dash');
  assert.equal(slugify('Price: 100% €off'), 'price-100-off');
});
test('custom separator is used everywhere', () => {
  assert.equal(slugify(' A & B ', { separator: '_' }), 'a_and_b');
  assert.equal(slugify('one two three', { separator: '--' }), 'one--two--three');
});
test('maxLength cuts at a word boundary', () => {
  assert.equal(slugify('the quick brown fox', { maxLength: 12 }), 'the-quick');
  assert.equal(slugify('the quick brown fox', { maxLength: 15 }), 'the-quick-brown');
  assert.equal(slugify('the quick brown fox', { maxLength: 19 }), 'the-quick-brown-fox');
  assert.equal(slugify('the quick brown fox', { maxLength: 100 }), 'the-quick-brown-fox');
  assert.equal(slugify('one two three', { separator: '--', maxLength: 9 }), 'one--two');
  assert.equal(slugify('one two three', { separator: '--', maxLength: 8 }), 'one--two');
  assert.equal(slugify('one two three', { separator: '--', maxLength: 7 }), 'one');
});
test('maxLength hard-cuts an overlong first word', () => {
  assert.equal(slugify('Supercalifragilistic word', { maxLength: 5 }), 'super');
});
test('empty results use the fallback', () => {
  assert.equal(slugify(''), '');
  assert.equal(slugify('!!! ---'), '');
  assert.equal(slugify('!!!', { fallback: 'untitled' }), 'untitled');
  assert.equal(slugify('', { fallback: 'Not A Slug!', maxLength: 3 }), 'Not A Slug!');
});
test('postUrl uses the slug', () => {
  const post = { title: 'Ça va? Notes & Thoughts', published: new Date(Date.UTC(2026, 2, 4, 12)) };
  assert.equal(postUrl(post), '/blog/2026-03-04/ca-va-notes-and-thoughts');
});
