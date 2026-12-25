import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS } from '../src/config/defaults.js';

test('defaults module exposes DEFAULTS', () => {
  assert.equal(DEFAULTS.port, 3000);
  assert.equal(DEFAULTS.host, 'localhost');
});
