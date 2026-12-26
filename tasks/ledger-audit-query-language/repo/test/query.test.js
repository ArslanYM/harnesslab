import test from 'node:test';
import assert from 'node:assert/strict';
import { createLedger } from '../src/ledger.js';
import { QueryError } from '../src/query.js';

function sampleLedger() {
  let day = 0;
  const ledger = createLedger({ clock: () => Date.UTC(2026, 0, 1, 12) + 86_400_000 * day++ });
  ledger.openAccount('acc-1', 'ann');
  ledger.openAccount('acc-2', 'bob');
  ledger.deposit('acc-1', 10_000, { reference: 'salary' });
  ledger.transfer('acc-1', 'acc-2', 3_000);
  ledger.withdraw('acc-2', 1_250);
  return ledger;
}

test('filter by event type', () => {
  const ledger = sampleLedger();
  assert.deepEqual(ledger.search('type=FundsDeposited').map((e) => e.seq), [3]);
  assert.deepEqual(ledger.search('').map((e) => e.seq), [1, 2, 3, 4, 5, 6]);
});

test('filter by amount and account', () => {
  const ledger = sampleLedger();
  assert.deepEqual(ledger.search('amount>=30 account=acc-2').map((e) => e.seq), [5]);
});

test('bad queries throw QueryError', () => {
  const ledger = sampleLedger();
  assert.throws(() => ledger.search('colour=red'), QueryError);
});
