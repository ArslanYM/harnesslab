import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRequiredString } from '../src/validators.js';

test('validateRequiredString rejects blank strings', () => {
  assert.equal(validateRequiredString('   ', 'name'), 'name is required');
  assert.equal(validateRequiredString('x', 'name'), null);
});
