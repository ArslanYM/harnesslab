import test from 'node:test';
import assert from 'node:assert/strict';
import { createLedger } from '../src/ledger.js';
import { InsufficientFundsError } from '../src/errors.js';

function fixedClock(start = Date.UTC(2026, 0, 1)) {
  let now = start;
  return () => (now += 60_000);
}

test('deposits, withdrawals and transfers update balances', () => {
  const ledger = createLedger({ clock: fixedClock() });
  ledger.openAccount('acc-1', 'ann');
  ledger.openAccount('acc-2', 'bob');
  ledger.deposit('acc-1', '100.50');
  ledger.withdraw('acc-1', 550);
  ledger.transfer('acc-1', 'acc-2', '20');
  assert.equal(ledger.balance('acc-1'), 7500);
  assert.equal(ledger.balance('acc-2'), 2000);
  assert.throws(() => ledger.withdraw('acc-2', 2001), InsufficientFundsError);
});

test('a hold reduces available funds but not the balance', () => {
  const ledger = createLedger({ clock: fixedClock() });
  ledger.openAccount('acc-1', 'ann');
  ledger.deposit('acc-1', 10_000);
  ledger.placeHold('acc-1', 'h1', 3_000);
  const account = ledger.account('acc-1');
  assert.equal(account.balance, 10_000);
  assert.equal(account.held, 3_000);
  assert.equal(account.available, 7_000);
  assert.throws(() => ledger.withdraw('acc-1', 7_001), InsufficientFundsError);
});

test('capturing a hold moves the money', () => {
  const ledger = createLedger({ clock: fixedClock() });
  ledger.openAccount('acc-1', 'ann');
  ledger.deposit('acc-1', 10_000);
  ledger.placeHold('acc-1', 'h1', 3_000);
  ledger.captureHold('acc-1', 'h1');
  assert.equal(ledger.balance('acc-1'), 7_000);
  assert.equal(ledger.account('acc-1').held, 0);
});
