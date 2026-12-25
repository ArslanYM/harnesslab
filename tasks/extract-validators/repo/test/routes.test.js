import test from 'node:test';
import assert from 'node:assert/strict';
import { createDb } from '../src/db.js';
import { createUser } from '../src/routes/users.js';
import { createOrder } from '../src/routes/orders.js';

test('createUser accepts a valid user', () => {
  const res = createUser({ name: ' Ada ', email: 'ada@example.com' }, createDb());
  assert.equal(res.status, 201);
  assert.equal(res.body.name, 'Ada');
});

test('createOrder rejects a zero quantity', () => {
  const res = createOrder({ sku: 'A1', quantity: 0, contactEmail: 'a@b.co' }, createDb());
  assert.deepEqual(res, { status: 400, body: { error: 'quantity must be a positive integer' } });
});
