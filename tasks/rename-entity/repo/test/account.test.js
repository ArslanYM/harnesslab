import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccount, accountDisplayName } from '../src/account.js';

test('createAccount builds a normalized record', () => {
  const a = createAccount({ id: 7, name: ' Ada ', email: 'ADA@X.IO', createdAt: '2026-01-01' });
  assert.deepEqual(a, { id: 7, name: 'Ada', email: 'ada@x.io', active: true, createdAt: '2026-01-01' });
  assert.equal(accountDisplayName(a), 'Ada <ada@x.io>');
});
