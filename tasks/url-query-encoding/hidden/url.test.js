import test from 'node:test';
import assert from 'node:assert/strict';
import { buildUrl } from '../src/url.js';
import { buildSearchUrl } from '../src/api.js';

const B = 'https://x.test/s';

test('encodes space, &, = in values and keys', () => {
  assert.equal(buildUrl(B, { q: 'a b&c=d' }), `${B}?q=a%20b%26c%3Dd`);
  assert.equal(buildUrl(B, { 'my key': 'v' }), `${B}?my%20key=v`);
});
test('encodes unicode as UTF-8 percent escapes', () => {
  assert.equal(buildUrl(B, { name: 'café' }), `${B}?name=caf%C3%A9`);
});
test('keeps 0, false and empty string', () => {
  assert.equal(buildUrl(B, { n: 0 }), `${B}?n=0`);
  assert.equal(buildUrl(B, { flag: false }), `${B}?flag=false`);
  assert.equal(buildUrl(B, { q: '' }), `${B}?q=`);
});
test('skips undefined and null, returns base when nothing left', () => {
  assert.equal(buildUrl(B, { a: undefined, b: null }), B);
  assert.equal(buildUrl(B, {}), B);
  assert.equal(buildUrl(B, { a: null, z: 1 }), `${B}?z=1`);
});
test('sorts keys ascending', () => {
  assert.equal(buildUrl(B, { zeta: 1, alpha: 2, mid: 3 }), `${B}?alpha=2&mid=3&zeta=1`);
});
test('appends with & when base already has a query', () => {
  assert.equal(buildUrl(`${B}?v=1`, { b: 2, a: 1 }), `${B}?v=1&a=1&b=2`);
  assert.equal(buildUrl(`${B}?v=1`, { a: null }), `${B}?v=1`);
});
test('example from the ticket', () => {
  assert.equal(buildUrl(B, { q: 'a b&c', page: 0, debug: null }), `${B}?page=0&q=a%20b%26c`);
});
test('buildSearchUrl keeps page 0 and encodes the term', () => {
  assert.equal(buildSearchUrl('café & bar', 0), 'https://api.example.com/search?page=0&q=caf%C3%A9%20%26%20bar');
  assert.equal(buildSearchUrl('x'), 'https://api.example.com/search?q=x');
  assert.equal(buildSearchUrl('x', 2), 'https://api.example.com/search?page=2&q=x');
});
