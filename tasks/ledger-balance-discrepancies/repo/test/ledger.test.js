import test from 'node:test';
import assert from 'node:assert/strict';
import { createLedger } from '../src/ledger.js';
import { InsufficientFundsError } from '../src/errors.js';

function fixedClock(start = Date.UTC(2026, 0, 1)) {
  let now = start;
  return () => (now += 60_000);
}

test('transfers move money between accounts', () => {
  const ledger = createLedger({ clock: fixedClock() });
  ledger.openAccount('acc-1', 'ann');
  ledger.openAccount('acc-2', 'bob');
  ledger.deposit('acc-1', 10_000);
  ledger.transfer('acc-1', 'acc-2', '20.25');
  assert.equal(ledger.balance('acc-1'), 7_975);
  assert.equal(ledger.balance('acc-2'), 2_025);
  assert.throws(() => ledger.withdraw('acc-2', 2_026), InsufficientFundsError);
});

test('decimal amounts with one fraction digit are tenths', () => {
  const ledger = createLedger({ clock: fixedClock() });
  ledger.openAccount('acc-1', 'ann');
  ledger.deposit('acc-1', '12.5');
  assert.equal(ledger.balance('acc-1'), 1_250);
});

test('full statement reconciles', () => {
  const ledger = createLedger({ clock: fixedClock() });
  ledger.openAccount('acc-1', 'ann');
  ledger.deposit('acc-1', 5_000);
  ledger.withdraw('acc-1', 1_000);
  const st = ledger.statement('acc-1');
  assert.equal(st.openingBalance, 0);
  assert.equal(st.closingBalance, 4_000);
  assert.deepEqual(st.totals, { credits: 5_000, debits: 1_000, net: 4_000 });
});
