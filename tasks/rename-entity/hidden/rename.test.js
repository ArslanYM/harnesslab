import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as account from '../src/account.js';
import * as customer from '../src/customer.js';
import { invoiceHeader } from '../src/billing.js';
import * as report from '../src/report.js';

const rec = (over = {}) => account.createAccount({ id: 1, name: 'Ada', email: 'ada@x.io', createdAt: '2026-01-01', ...over });

test('account.js exports the renamed functions with unchanged behaviour', () => {
  assert.deepEqual(rec({ name: '  Ada  ', email: 'ADA@X.IO' }), { id: 1, name: 'Ada', email: 'ada@x.io', active: true, createdAt: '2026-01-01' });
  assert.equal(account.accountDisplayName(rec()), 'Ada <ada@x.io>');
  assert.equal(account.accountDisplayName(rec({ email: '' })), 'Ada');
  const list = [rec({ id: 1, email: 'a@x.io' }), rec({ id: 2, email: 'b@x.io' })];
  assert.equal(account.findAccountByEmail(list, 'B@X.IO').id, 2);
  assert.equal(account.findAccountByEmail(list, 'c@x.io'), null);
  assert.equal(account.isAccountActive(rec()), true);
  assert.equal(account.isAccountActive({ ...rec(), active: false }), false);
});

test('createAccount error message says "account"', () => {
  assert.throws(() => account.createAccount({ id: 1, name: '   ' }), { message: 'account name is required' });
});

test('old customer.js names are the very same functions as the new ones', () => {
  assert.equal(customer.createCustomer, account.createAccount);
  assert.equal(customer.customerDisplayName, account.accountDisplayName);
  assert.equal(customer.findCustomerByEmail, account.findAccountByEmail);
  assert.equal(customer.isCustomerActive, account.isAccountActive);
});

test('old imports still work', () => {
  const c = customer.createCustomer({ id: 3, name: 'Bo', email: 'BO@Y.IO', createdAt: 'x' });
  assert.equal(customer.customerDisplayName(c), 'Bo <bo@y.io>');
  assert.equal(customer.findCustomerByEmail([c], 'bo@y.io'), c);
});

test('billing output is unchanged', () => {
  assert.equal(invoiceHeader(rec(), 1250), 'Bill to: Ada <ada@x.io> · 12.50 EUR');
  assert.equal(invoiceHeader({ ...rec(), active: false }, -300), 'Bill to: Ada <ada@x.io> [INACTIVE] · -3.00 EUR');
});

test('report exports summarizeAccounts with "account" wording', () => {
  assert.equal(typeof report.summarizeAccounts, 'function');
  assert.equal(report.summarizeAccounts([rec(), { ...rec(), active: false }, rec()]), '2 active of 3 accounts');
  assert.equal(report.summarizeAccounts([rec()]), '1 active of 1 account');
  assert.equal(report.summarizeAccounts([]), '0 active of 0 accounts');
});

test('no other src module imports from customer.js', () => {
  const dir = new URL('../src/', import.meta.url);
  for (const f of readdirSync(dir).filter(f => f.endsWith('.js') && f !== 'customer.js')) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    assert.doesNotMatch(src, /from\s+['"]\.\/customer(\.js)?['"]/, `${f} still imports ./customer.js`);
  }
});
