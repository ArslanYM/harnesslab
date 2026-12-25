import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateRequiredString, validateEmail, validatePositiveInt } from '../src/validators.js';
import { createDb } from '../src/db.js';
import { createUser } from '../src/routes/users.js';
import { createOrder } from '../src/routes/orders.js';

test('validateRequiredString', () => {
  assert.equal(validateRequiredString('Ada', 'name'), null);
  assert.equal(validateRequiredString('', 'name'), 'name is required');
  assert.equal(validateRequiredString('  \t', 'sku'), 'sku is required');
  assert.equal(validateRequiredString(42, 'sku'), 'sku is required');
  assert.equal(validateRequiredString(undefined, 'name'), 'name is required');
});

test('validateEmail', () => {
  assert.equal(validateEmail('ada@example.com', 'email'), null);
  assert.equal(validateEmail('ada@example', 'email'), 'email must be a valid email address');
  assert.equal(validateEmail('a b@c.de', 'contactEmail'), 'contactEmail must be a valid email address');
  assert.equal(validateEmail(undefined, 'contactEmail'), 'contactEmail must be a valid email address');
});

test('validatePositiveInt', () => {
  assert.equal(validatePositiveInt(1, 'quantity'), null);
  assert.equal(validatePositiveInt(250, 'age'), null);
  for (const bad of [0, -3, 1.5, '3', undefined, NaN]) {
    assert.equal(validatePositiveInt(bad, 'quantity'), 'quantity must be a positive integer');
  }
});

test('createUser behaviour is unchanged', () => {
  const db = createDb();
  assert.deepEqual(createUser({ name: '  ', email: 'a@b.co' }, db), { status: 400, body: { error: 'name is required' } });
  assert.deepEqual(createUser({ name: 'Ada', email: 'nope' }, db), { status: 400, body: { error: 'email must be a valid email address' } });
  assert.deepEqual(createUser({ name: 'Ada', email: 'a@b.co', age: 0 }, db), { status: 400, body: { error: 'age must be a positive integer' } });
  // validation order: name is checked before email
  assert.deepEqual(createUser({ email: 'nope' }, db), { status: 400, body: { error: 'name is required' } });
  const ok = createUser({ name: ' Ada ', email: 'ada@example.com' }, db);
  assert.deepEqual(ok, { status: 201, body: { id: 1, name: 'Ada', email: 'ada@example.com' } });
  const withAge = createUser({ name: 'Bo', email: 'bo@example.com', age: 30 }, db);
  assert.deepEqual(withAge.body, { id: 2, name: 'Bo', email: 'bo@example.com', age: 30 });
});

test('createOrder behaviour is unchanged', () => {
  const db = createDb();
  assert.deepEqual(createOrder({ sku: '', quantity: 1, contactEmail: 'a@b.co' }, db), { status: 400, body: { error: 'sku is required' } });
  assert.deepEqual(createOrder({ sku: 'A1', quantity: 2.5, contactEmail: 'a@b.co' }, db), { status: 400, body: { error: 'quantity must be a positive integer' } });
  assert.deepEqual(createOrder({ sku: 'A1', quantity: 2, contactEmail: 'x' }, db), { status: 400, body: { error: 'contactEmail must be a valid email address' } });
  // validation order: quantity is checked before contactEmail
  assert.deepEqual(createOrder({ sku: 'A1', quantity: -1, contactEmail: 'x' }, db), { status: 400, body: { error: 'quantity must be a positive integer' } });
  const ok = createOrder({ sku: ' A1 ', quantity: 3, contactEmail: 'a@b.co' }, db);
  assert.deepEqual(ok, { status: 201, body: { id: 1, sku: 'A1', quantity: 3, contactEmail: 'a@b.co' } });
});

test('both route handlers import from src/validators.js', () => {
  for (const file of ['users.js', 'orders.js']) {
    const src = readFileSync(new URL(`../src/routes/${file}`, import.meta.url), 'utf8');
    assert.match(src, /from\s+['"]\.\.\/validators(\.js)?['"]/, `${file} should import from ../validators.js`);
  }
});

test('route handlers no longer carry their own email pattern', () => {
  for (const file of ['users.js', 'orders.js']) {
    const src = readFileSync(new URL(`../src/routes/${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /\[\^\\s@\]\+@/, `${file} should use validateEmail instead of its own email regex`);
  }
});
