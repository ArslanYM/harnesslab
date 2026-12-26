import test from 'node:test';
import assert from 'node:assert/strict';
import { createLedger } from '../src/ledger.js';
import { parseAmount, formatCents } from '../src/money.js';
import { BalanceProjection } from '../src/projections.js';
import { accountHistory, formatStatement, statement } from '../src/audit.js';
import { ValidationError } from '../src/errors.js';

const DAY = 86_400_000;

// Each append happens on the next day at 12:00 UTC, starting 2026-01-01.
function dailyClock() {
  let day = 0;
  return () => Date.UTC(2026, 0, 1, 12) + DAY * day++;
}

// Jan 01 open acc-1, 02 open acc-2, 03 deposit acc-1 100.00, 04 deposit acc-2 50.00,
// 05 transfer acc-1 -> acc-2 30.00, 06 withdraw acc-2 10.00, 07 deposit acc-1 7.50,
// 08 withdraw acc-1 2.50
function busyLedger() {
  const ledger = createLedger({ clock: dailyClock() });
  ledger.openAccount('acc-1', 'ann');
  ledger.openAccount('acc-2', 'bob');
  ledger.deposit('acc-1', '100');
  ledger.deposit('acc-2', 5_000);
  ledger.transfer('acc-1', 'acc-2', '30.0', { transferId: 't1' });
  ledger.withdraw('acc-2', '10');
  ledger.deposit('acc-1', '7.5');
  ledger.withdraw('acc-1', '2.5');
  return ledger;
}

function freshProjection(store) {
  const p = new BalanceProjection();
  p.catchUp(store);
  return p;
}

test('parseAmount treats one fraction digit as tenths', () => {
  assert.equal(parseAmount('12.5'), 1_250);
  assert.equal(parseAmount('0.1'), 10);
  assert.equal(parseAmount('-3.5'), -350);
  assert.equal(parseAmount(' 9.9 '), 990);
});

test('parseAmount keeps other formats unchanged', () => {
  assert.equal(parseAmount('12.05'), 1_205);
  assert.equal(parseAmount('0.01'), 1);
  assert.equal(parseAmount('7'), 700);
  assert.equal(parseAmount(1_250), 1_250);
  for (const bad of ['1.234', 'abc', '1.', '', '1,50']) {
    assert.throws(() => parseAmount(bad), ValidationError, bad);
  }
  for (const cents of [0, 5, 50, 1_250, -350, 123_456]) {
    assert.equal(parseAmount(formatCents(cents)), cents);
  }
});

test('commands accept tenths', () => {
  const ledger = busyLedger();
  assert.equal(ledger.balance('acc-1'), 7_500);
  assert.equal(ledger.balance('acc-2'), 7_000);
  ledger.deposit('acc-2', '0.5');
  ledger.withdraw('acc-1', '1.2');
  assert.equal(ledger.balance('acc-2'), 7_050);
  assert.equal(ledger.balance('acc-1'), 7_380);
});

test('a snapshot is not changed by later events', () => {
  const ledger = busyLedger();
  const snap = ledger.projection.snapshot();
  const before = structuredClone(snap);
  ledger.deposit('acc-1', 1_000);
  ledger.withdraw('acc-2', 7_000);
  ledger.closeAccount('acc-2');
  assert.deepEqual(snap, before);
  assert.equal(snap.accounts['acc-1'].balance, 7_500);
  assert.equal(snap.accounts['acc-2'].status, 'open');
});

test('restore + catchUp equals a projection built from scratch', () => {
  const ledger = busyLedger();
  const snap = ledger.projection.snapshot();
  ledger.deposit('acc-1', 1_000);
  ledger.transfer('acc-2', 'acc-1', 500);
  const restored = BalanceProjection.fromSnapshot(snap);
  assert.equal(restored.balance('acc-1'), 7_500);
  restored.catchUp(ledger.store);
  assert.equal(restored.balance('acc-1'), 9_000);
  assert.equal(restored.balance('acc-2'), 6_500);
  assert.deepEqual(restored.all(), freshProjection(ledger.store).all());
  assert.deepEqual(restored.all(), ledger.accounts());
  assert.deepEqual(restored.totals(), { accounts: 2, open: 2, balance: 15_500 });
});

test('the same snapshot can be restored more than once', () => {
  const ledger = busyLedger();
  const snap = ledger.projection.snapshot();
  ledger.deposit('acc-2', 250);
  const first = BalanceProjection.fromSnapshot(snap);
  first.catchUp(ledger.store);
  ledger.withdraw('acc-1', 500);
  const second = BalanceProjection.fromSnapshot(snap);
  second.catchUp(ledger.store);
  first.catchUp(ledger.store);
  assert.deepEqual(first.all(), second.all());
  assert.equal(second.balance('acc-1'), 7_000);
  assert.equal(second.balance('acc-2'), 7_250);
  assert.equal(second.get('acc-1').movements, 5);
});

test('a snapshot of a restored projection is independent as well', () => {
  const ledger = busyLedger();
  const restored = BalanceProjection.fromSnapshot(ledger.projection.snapshot());
  const snap2 = restored.snapshot();
  ledger.deposit('acc-1', 100);
  restored.catchUp(ledger.store);
  assert.equal(snap2.accounts['acc-1'].balance, 7_500);
  assert.equal(BalanceProjection.fromSnapshot(snap2).balance('acc-1'), 7_500);
});

test('statement from a date carries the earlier balance forward', () => {
  const ledger = busyLedger();
  const st = ledger.statement('acc-1', { from: '2026-01-05' });
  assert.equal(st.openingBalance, 10_000);
  assert.deepEqual(st.entries.map((e) => [e.kind, e.amount, e.balance]), [
    ['transfer-out', -3_000, 7_000],
    ['deposit', 750, 7_750],
    ['withdrawal', -250, 7_500],
  ]);
  assert.equal(st.closingBalance, 7_500);
  assert.equal(st.closingBalance, ledger.balance('acc-1'));
  assert.deepEqual(st.totals, { credits: 750, debits: 3_250, net: -2_500 });
});

test('statement for a bounded range (to is exclusive)', () => {
  const ledger = busyLedger();
  const st = statement(ledger.store, 'acc-1', { from: '2026-01-05', to: '2026-01-08' });
  assert.equal(st.openingBalance, 10_000);
  assert.deepEqual(st.entries.map((e) => e.balance), [7_000, 7_750]);
  assert.equal(st.closingBalance, 7_750);
  const sum = st.entries.reduce((s, e) => s + e.amount, 0);
  assert.equal(st.openingBalance + sum, st.closingBalance);
});

test('incoming transfers and Date bounds', () => {
  const ledger = busyLedger();
  const h2 = accountHistory(ledger.store, 'acc-2', { from: new Date(Date.UTC(2026, 0, 5)) });
  assert.equal(h2.openingBalance, 5_000);
  assert.deepEqual(h2.entries.map((e) => [e.kind, e.balance]), [['transfer-in', 8_000], ['withdrawal', 7_000]]);
  assert.equal(h2.closingBalance, 7_000);
  const h1 = accountHistory(ledger.store, 'acc-1', { from: new Date(Date.UTC(2026, 0, 7)) });
  assert.equal(h1.openingBalance, 7_000);
  assert.deepEqual(h1.entries.map((e) => e.balance), [7_750, 7_500]);
});

test('range after the last event has no entries and closing equals opening', () => {
  const ledger = busyLedger();
  const h = accountHistory(ledger.store, 'acc-1', { from: '2026-02-01' });
  assert.deepEqual(h.entries, []);
  assert.equal(h.openingBalance, 7_500);
  assert.equal(h.closingBalance, 7_500);
});

test('formatted range statement shows reconciled numbers', () => {
  const ledger = busyLedger();
  const text = ledger.printStatement('acc-1', { from: '2026-01-05' });
  const lines = text.split('\n');
  assert.equal(lines[0], 'Statement for acc-1');
  assert.equal(lines[1], 'Opening balance: 100.00');
  assert.ok(lines[2].includes('-30.00') && lines[2].includes('70.00'), lines[2]);
  assert.ok(lines[4].includes('75.00'), lines[4]);
  assert.equal(lines[5], 'Closing balance: 75.00');
  assert.equal(formatStatement(statement(ledger.store, 'acc-2', { from: '2026-01-06' })).split('\n')[1], 'Opening balance: 80.00');
});
