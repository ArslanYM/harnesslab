import test from 'node:test';
import assert from 'node:assert/strict';
import { createLedger } from '../src/ledger.js';
import { BalanceProjection } from '../src/projections.js';
import { EventTypes, describeEvent } from '../src/events.js';
import { activeHolds, activityByOwner, largeMovements, formatStatement, statement } from '../src/audit.js';
import {
  AccountClosedError,
  IdempotencyError,
  InsufficientFundsError,
  NotFoundError,
  ValidationError,
} from '../src/errors.js';

function fixedClock(start = Date.UTC(2026, 0, 1)) {
  let now = start;
  return () => (now += 60_000);
}

function funded(amount = 10_000) {
  const ledger = createLedger({ clock: fixedClock() });
  ledger.openAccount('acc-1', 'ann');
  ledger.openAccount('acc-2', 'bob');
  ledger.deposit('acc-1', amount);
  return ledger;
}

test('event types and descriptions', () => {
  assert.equal(EventTypes.HOLD_PLACED, 'HoldPlaced');
  assert.equal(EventTypes.HOLD_CAPTURED, 'HoldCaptured');
  assert.equal(EventTypes.HOLD_RELEASED, 'HoldReleased');
  assert.equal(describeEvent({ type: 'HoldPlaced', data: { holdId: 'h9' } }), 'Hold h9 placed');
  assert.equal(describeEvent({ type: 'HoldCaptured', data: { holdId: 'h9' } }), 'Hold h9 captured');
  assert.equal(describeEvent({ type: 'HoldReleased', data: { holdId: 'h9' } }), 'Hold h9 released');
});

test('PlaceHold appends HoldPlaced and reduces available only', () => {
  const ledger = funded();
  const result = ledger.placeHold('acc-1', 'h1', '25.5');
  assert.equal(result.duplicate, false);
  assert.equal(result.accountId, 'acc-1');
  assert.equal(result.holdId, 'h1');
  assert.equal(result.amount, 2550);
  assert.equal(result.events.length, 1);
  assert.equal(result.events[0].type, 'HoldPlaced');
  assert.deepEqual({ ...result.events[0].data }, { accountId: 'acc-1', holdId: 'h1', amount: 2550 });
  const account = ledger.account('acc-1');
  assert.equal(account.balance, 10_000);
  assert.equal(account.held, 2550);
  assert.equal(account.available, 7450);
  assert.equal(ledger.accounts().find((a) => a.accountId === 'acc-1').available, 7450);
  assert.equal(ledger.account('acc-2').held, 0);
  assert.equal(ledger.account('acc-2').available, 0);
});

test('withdraw, transfer and further holds are limited by available funds', () => {
  const ledger = funded();
  ledger.placeHold('acc-1', 'h1', 6_000);
  assert.throws(() => ledger.withdraw('acc-1', 4_001), (e) => e instanceof InsufficientFundsError && e.available === 4_000);
  assert.throws(() => ledger.transfer('acc-1', 'acc-2', 4_001), (e) => e instanceof InsufficientFundsError && e.available === 4_000);
  assert.throws(() => ledger.placeHold('acc-1', 'h2', 4_001), (e) => e instanceof InsufficientFundsError && e.available === 4_000);
  ledger.placeHold('acc-1', 'h2', 1_000);
  ledger.transfer('acc-1', 'acc-2', 3_000);
  assert.equal(ledger.account('acc-1').available, 0);
  assert.equal(ledger.balance('acc-1'), 7_000);
  assert.throws(() => ledger.withdraw('acc-1', 1), (e) => e instanceof InsufficientFundsError && e.available === 0);
});

test('PlaceHold validation and duplicate hold ids', () => {
  const ledger = funded();
  assert.throws(() => ledger.placeHold('acc-1', '', 100), ValidationError);
  assert.throws(() => ledger.placeHold('acc-1', 'h1', 0), ValidationError);
  assert.throws(() => ledger.placeHold('acc-1', 'h1', '-1'), ValidationError);
  assert.throws(() => ledger.placeHold('nope', 'h1', 100), NotFoundError);
  ledger.placeHold('acc-1', 'h1', 100);
  assert.throws(() => ledger.placeHold('acc-1', 'h1', 100), {
    name: 'ValidationError',
    message: 'hold h1 already exists on account acc-1',
  });
  ledger.releaseHold('acc-1', 'h1');
  assert.throws(() => ledger.placeHold('acc-1', 'h1', 100), {
    name: 'ValidationError',
    message: 'hold h1 already exists on account acc-1',
  });
  ledger.deposit('acc-2', 100);
  assert.equal(ledger.placeHold('acc-2', 'h1', 100).holdId, 'h1');
});

test('full capture debits the hold amount', () => {
  const ledger = funded();
  ledger.placeHold('acc-1', 'h1', 3_000);
  const result = ledger.captureHold('acc-1', 'h1');
  assert.equal(result.amount, 3_000);
  assert.equal(result.released, 0);
  assert.equal(result.holdId, 'h1');
  assert.equal(result.events[0].type, 'HoldCaptured');
  assert.deepEqual({ ...result.events[0].data }, { accountId: 'acc-1', holdId: 'h1', amount: 3_000, released: 0 });
  const account = ledger.account('acc-1');
  assert.equal(account.balance, 7_000);
  assert.equal(account.held, 0);
  assert.equal(account.available, 7_000);
  assert.equal(account.debits, 3_000);
  assert.equal(account.movements, 2);
});

test('partial capture releases the remainder', () => {
  const ledger = funded();
  ledger.placeHold('acc-1', 'h1', 3_000);
  ledger.placeHold('acc-1', 'h2', 1_000);
  const result = ledger.captureHold('acc-1', 'h1', '12.5');
  assert.equal(result.amount, 1_250);
  assert.equal(result.released, 1_750);
  assert.deepEqual({ ...result.events[0].data }, { accountId: 'acc-1', holdId: 'h1', amount: 1_250, released: 1_750 });
  const account = ledger.account('acc-1');
  assert.equal(account.balance, 8_750);
  assert.equal(account.held, 1_000);
  assert.equal(account.available, 7_750);
  ledger.withdraw('acc-1', 7_750);
  assert.equal(ledger.balance('acc-1'), 1_000);
});

test('capture amount must be positive and within the hold', () => {
  const ledger = funded();
  ledger.placeHold('acc-1', 'h1', 3_000);
  assert.throws(() => ledger.captureHold('acc-1', 'h1', 3_001), ValidationError);
  assert.throws(() => ledger.captureHold('acc-1', 'h1', 0), ValidationError);
  assert.throws(() => ledger.captureHold('acc-1', 'h1', 'abc'), ValidationError);
  assert.equal(ledger.account('acc-1').held, 3_000);
  assert.equal(ledger.captureHold('acc-1', 'h1', 3_000).released, 0);
});

test('release restores available funds; settled holds are not found', () => {
  const ledger = funded();
  ledger.placeHold('acc-1', 'h1', 3_000);
  const result = ledger.releaseHold('acc-1', 'h1');
  assert.equal(result.amount, 3_000);
  assert.equal(result.events[0].type, 'HoldReleased');
  assert.deepEqual({ ...result.events[0].data }, { accountId: 'acc-1', holdId: 'h1', amount: 3_000 });
  assert.equal(ledger.account('acc-1').available, 10_000);
  assert.equal(ledger.balance('acc-1'), 10_000);
  const notFound = { name: 'NotFoundError', message: 'hold h1 not found on account acc-1' };
  assert.throws(() => ledger.captureHold('acc-1', 'h1'), notFound);
  assert.throws(() => ledger.releaseHold('acc-1', 'h1'), notFound);
  ledger.placeHold('acc-1', 'h2', 500);
  ledger.captureHold('acc-1', 'h2');
  assert.throws(() => ledger.releaseHold('acc-1', 'h2'), { name: 'NotFoundError', message: 'hold h2 not found on account acc-1' });
  assert.throws(() => ledger.captureHold('acc-1', 'zz'), { name: 'NotFoundError', message: 'hold zz not found on account acc-1' });
  assert.throws(() => ledger.execute({ type: 'ReleaseHold', accountId: 'acc-2', holdId: 'h2' }), NotFoundError);
});

test('accounts with active holds cannot be closed', () => {
  const ledger = funded(500);
  ledger.placeHold('acc-1', 'h1', 500);
  assert.throws(() => ledger.closeAccount('acc-1'), { name: 'ValidationError', message: 'account acc-1 has active holds' });
  ledger.captureHold('acc-1', 'h1');
  ledger.closeAccount('acc-1');
  assert.equal(ledger.account('acc-1').status, 'closed');
  assert.throws(() => ledger.placeHold('acc-1', 'h2', 1), AccountClosedError);
});

test('statements show captures but not placements or releases', () => {
  const ledger = funded();
  ledger.placeHold('acc-1', 'h1', 3_000);
  ledger.placeHold('acc-1', 'h2', 1_000);
  ledger.captureHold('acc-1', 'h1', 2_000);
  ledger.releaseHold('acc-1', 'h2');
  const st = ledger.statement('acc-1');
  assert.deepEqual(st.entries.map((e) => [e.kind, e.amount, e.balance, e.description]), [
    ['deposit', 10_000, 10_000, 'Deposit'],
    ['capture', -2_000, 8_000, 'Hold h1 captured'],
  ]);
  assert.equal(st.closingBalance, 8_000);
  assert.deepEqual(st.totals, { credits: 10_000, debits: 2_000, net: 8_000 });
  const text = formatStatement(statement(ledger.store, 'acc-1'));
  const line = text.split('\n').find((l) => l.includes('Hold h1 captured'));
  assert.ok(line.includes('CAPTURE'), line);
  assert.ok(line.includes('-20.00'), line);
});

test('activeHolds lists only active holds in seq order', () => {
  const ledger = funded();
  ledger.placeHold('acc-1', 'b', 100);
  ledger.placeHold('acc-1', 'a', 200);
  ledger.placeHold('acc-1', 'c', 300);
  ledger.releaseHold('acc-1', 'b');
  const holds = ledger.holds('acc-1');
  const placed = ledger.store.readStream('acc-1').filter((e) => e.type === 'HoldPlaced');
  assert.deepEqual(holds, [
    { holdId: 'a', amount: 200, placedAt: placed[1].at, seq: placed[1].seq },
    { holdId: 'c', amount: 300, placedAt: placed[2].at, seq: placed[2].seq },
  ]);
  assert.deepEqual(activeHolds(ledger.store, 'acc-2'), []);
  assert.throws(() => activeHolds(ledger.store, 'ghost'), { name: 'NotFoundError', message: 'account ghost not found' });
});

test('hold commands are idempotent', () => {
  const ledger = funded();
  const first = ledger.placeHold('acc-1', 'h1', 1_000, { idempotencyKey: 'k-1' });
  const again = ledger.placeHold('acc-1', 'h1', 1_000, { idempotencyKey: 'k-1' });
  assert.equal(again.duplicate, true);
  assert.equal(again.events[0].seq, first.events[0].seq);
  assert.equal(ledger.account('acc-1').held, 1_000);
  assert.throws(() => ledger.placeHold('acc-1', 'h1', 999, { idempotencyKey: 'k-1' }), IdempotencyError);
  ledger.captureHold('acc-1', 'h1', undefined, { idempotencyKey: 'k-2' });
  const dup = ledger.captureHold('acc-1', 'h1', undefined, { idempotencyKey: 'k-2' });
  assert.equal(dup.duplicate, true);
  assert.equal(dup.released, 0);
  assert.equal(ledger.balance('acc-1'), 9_000);
});

test('projection snapshots keep held amounts across catch-up', () => {
  const ledger = funded();
  ledger.placeHold('acc-1', 'h1', 3_000);
  ledger.placeHold('acc-1', 'h2', 2_000);
  const snap = ledger.projection.snapshot();
  ledger.captureHold('acc-1', 'h1', 1_000);
  ledger.releaseHold('acc-1', 'h2');
  ledger.placeHold('acc-1', 'h3', 500);
  const restored = BalanceProjection.fromSnapshot(snap);
  assert.equal(restored.get('acc-1').held, 5_000);
  restored.catchUp(ledger.store);
  assert.deepEqual(restored.get('acc-1'), ledger.account('acc-1'));
  assert.equal(restored.get('acc-1').held, 500);
  assert.equal(restored.get('acc-1').available, 8_500);
  assert.deepEqual(ledger.totals(), { accounts: 2, open: 2, balance: 9_000, held: 500 });
});

test('captures count as debits in audit aggregates', () => {
  const ledger = funded();
  ledger.placeHold('acc-1', 'h1', 6_000);
  ledger.captureHold('acc-1', 'h1', 5_000);
  assert.deepEqual(activityByOwner(ledger.store).ann, { accounts: 1, credits: 10_000, debits: 5_000 });
  const big = largeMovements(ledger.store, { minAmount: 5_000 });
  assert.deepEqual(big.map((m) => [m.type, m.amount]), [['FundsDeposited', 10_000], ['HoldCaptured', -5_000]]);
});
