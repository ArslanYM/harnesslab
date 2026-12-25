import test from 'node:test';
import assert from 'node:assert/strict';
import { buildUrl } from '../src/url.js';

test('encodes spaces as %20', () => {
  assert.equal(buildUrl('https://x.test/s', { q: 'a b' }), 'https://x.test/s?q=a%20b');
});
test('skips null and undefined', () => {
  assert.equal(buildUrl('https://x.test/s', { a: null, b: undefined }), 'https://x.test/s');
});
