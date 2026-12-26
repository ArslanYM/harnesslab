import test from 'node:test';
import assert from 'node:assert/strict';
import { createLedger } from '../src/ledger.js';
import { QueryError, matches, parseQuery, runQuery } from '../src/query.js';
import { ValidationError } from '../src/errors.js';

const DAY = 86_400_000;

// seq 1 Jan 1 AccountOpened acc-1        seq 2 Jan 2 AccountOpened acc-2
// seq 3 Jan 3 deposit acc-1 100.00 'salary'
// seq 4 Jan 4 deposit acc-2 25.00 'rent march'
// seq 5/6 Jan 5 transfer t1 acc-1 -> acc-2 30.00
// seq 7 Jan 6 withdraw acc-2 12.50 (no reference)
// seq 8 Jan 7 withdraw acc-1 9.99 'atm "east"'
// seq 9 Jan 8 deposit acc-1 30.00 'bonus'
function sampleLedger() {
  let day = 0;
  const ledger = createLedger({ clock: () => Date.UTC(2026, 0, 1, 12) + DAY * day++ });
  ledger.openAccount('acc-1', 'ann');
  ledger.openAccount('acc-2', 'bob');
  ledger.deposit('acc-1', 10_000, { reference: 'salary' });
  ledger.deposit('acc-2', 2_500, { reference: 'rent march' });
  ledger.transfer('acc-1', 'acc-2', 3_000, { transferId: 't1' });
  ledger.withdraw('acc-2', 1_250);
  ledger.withdraw('acc-1', 999, { reference: 'atm "east"' });
  ledger.deposit('acc-1', 3_000, { reference: 'bonus' });
  return ledger;
}

const ledger = sampleLedger();
const events = ledger.store.readAll();
const seqs = (text) => runQuery(events, text).map((e) => e.seq);

function throwsQuery(text, message, position) {
  assert.throws(() => parseQuery(text), (error) => {
    assert.ok(error instanceof QueryError, `${text}: expected QueryError, got ${error}`);
    assert.equal(error.message, message, text);
    assert.equal(error.position, position, text);
    return true;
  });
}

test('QueryError is a ValidationError with a position', () => {
  const error = new QueryError('boom', 7);
  assert.ok(error instanceof ValidationError);
  assert.ok(error instanceof Error);
  assert.equal(error.name, 'QueryError');
  assert.equal(error.code, 'VALIDATION');
  assert.equal(error.position, 7);
  assert.equal(error.message, 'boom');
});

test('parseQuery builds the documented AST', () => {
  assert.deepEqual(parseQuery('amount>=10 type:FundsDeposited,FundsWithdrawn sort=-at limit=5'), {
    filters: [
      { field: 'amount', op: '>=', values: [1000] },
      { field: 'type', op: '=', values: ['FundsDeposited', 'FundsWithdrawn'] },
    ],
    sort: { field: 'at', direction: 'desc' },
    limit: 5,
  });
  const empty = { filters: [], sort: { field: 'seq', direction: 'asc' }, limit: null };
  assert.deepEqual(parseQuery(''), empty);
  assert.deepEqual(parseQuery(' \t\n '), empty);
});

test('values are normalized per field', () => {
  assert.deepEqual(parseQuery('  at>=2026-01-05\tseq<12   amount!=12.5 account:acc-1 sort:amount ').filters, [
    { field: 'at', op: '>=', values: [Date.UTC(2026, 0, 5)] },
    { field: 'seq', op: '<', values: [12] },
    { field: 'amount', op: '!=', values: [1250] },
    { field: 'account', op: '=', values: ['acc-1'] },
  ]);
  assert.deepEqual(parseQuery('at<2026-03-04T05:06Z').filters[0].values, [Date.UTC(2026, 2, 4, 5, 6)]);
  assert.deepEqual(parseQuery('at<2026-03-04T05:06:07Z').filters[0].values, [Date.UTC(2026, 2, 4, 5, 6, 7)]);
  assert.deepEqual(parseQuery('at<2024-02-29T23:59:59.123Z').filters[0].values, [Date.UTC(2024, 1, 29, 23, 59, 59, 123)]);
  assert.deepEqual(parseQuery('sort=seq').sort, { field: 'seq', direction: 'asc' });
  assert.deepEqual(parseQuery('limit=1000').limit, 1000);
});

test('quoted values: spaces, commas and escapes', () => {
  assert.deepEqual(parseQuery('ref="rent march"').filters[0].values, ['rent march']);
  assert.deepEqual(parseQuery('ref="a,b" type=X').filters[0].values, ['a,b']);
  assert.deepEqual(parseQuery('ref="atm \\"east\\""').filters[0].values, ['atm "east"']);
  assert.deepEqual(parseQuery('ref="back\\\\slash"').filters[0].values, ['back\\slash']);
  assert.deepEqual(parseQuery('amount>"12.5"').filters[0].values, [1250]);
});

test('type, account and ref filters', () => {
  assert.deepEqual(seqs('type=FundsDeposited,FundsWithdrawn'), [3, 4, 7, 8, 9]);
  assert.deepEqual(seqs('type=FundsDeposited account!=acc-2'), [3, 9]);
  assert.deepEqual(seqs('account=acc-1,acc-2 type!=AccountOpened,TransferSent,TransferReceived'), [3, 4, 7, 8, 9]);
  assert.deepEqual(seqs('type=fundsdeposited'), []);
  assert.deepEqual(seqs('ref="rent march"'), [4]);
  assert.deepEqual(seqs('ref=salary,bonus'), [3, 9]);
  assert.deepEqual(seqs('ref="atm \\"east\\""'), [8]);
  assert.deepEqual(seqs('ref!=salary'), [1, 2, 4, 5, 6, 7, 8, 9]);
});

test('amount comparisons skip events without an amount except for !=', () => {
  assert.deepEqual(seqs('amount>=30'), [3, 5, 6, 9]);
  assert.deepEqual(seqs('amount<12.5'), [8]);
  assert.deepEqual(seqs('amount<=12.5'), [7, 8]);
  assert.deepEqual(seqs('amount=30'), [5, 6, 9]);
  assert.deepEqual(seqs('amount>9.99 amount<30'), [4, 7]);
  assert.deepEqual(seqs('amount!=30'), [1, 2, 3, 4, 7, 8]);
});

test('at and seq filters', () => {
  assert.deepEqual(seqs('at>=2026-01-05 at<2026-01-07'), [5, 6, 7]);
  assert.deepEqual(seqs('at=2026-01-05T12:00Z'), [5, 6]);
  assert.deepEqual(seqs('at>2026-01-05T12:00:00.000Z'), [7, 8, 9]);
  assert.deepEqual(seqs('at<=2026-01-02T12:00:00Z'), [1, 2]);
  assert.deepEqual(seqs('at!=2026-01-05T12:00Z seq<=7'), [1, 2, 3, 4, 7]);
  assert.deepEqual(seqs('seq>3 seq<=6'), [4, 5, 6]);
  assert.deepEqual(seqs('seq=0'), []);
});

test('sorting, tie-breaks and missing amounts', () => {
  assert.deepEqual(seqs('sort=-amount'), [3, 5, 6, 9, 4, 7, 8, 1, 2]);
  assert.deepEqual(seqs('sort=amount'), [8, 7, 4, 5, 6, 9, 3, 1, 2]);
  assert.deepEqual(seqs('sort=-at'), [9, 8, 7, 5, 6, 4, 3, 2, 1]);
  assert.deepEqual(seqs('sort:-seq type=TransferSent,TransferReceived'), [6, 5]);
});

test('limit applies after sorting; input is not mutated', () => {
  assert.deepEqual(seqs('account=acc-1 sort=-amount limit=2'), [3, 5]);
  assert.deepEqual(seqs('limit=3'), [1, 2, 3]);
  const input = [...events].reverse();
  const copy = [...input];
  const result = runQuery(input, 'sort=seq limit=2');
  assert.deepEqual(input, copy);
  assert.notEqual(result, input);
  assert.equal(result[0], events[0]);
  assert.equal(result[1], events[1]);
});

test('matches() evaluates parsed filters only', () => {
  const query = parseQuery('account=acc-2 amount>=25 limit=1 sort=-amount');
  assert.deepEqual(events.filter((e) => matches(e, query)).map((e) => e.seq), [4, 6]);
  assert.equal(matches(events[0], parseQuery('')), true);
});

test('errors: field names and operators', () => {
  throwsQuery('type=X  >5', 'expected field name', 8);
  throwsQuery('Type=x', 'expected field name', 0);
  throwsQuery('type=a owner=bob', 'unknown field "owner"', 7);
  throwsQuery('type=a amount', 'missing operator after "amount"', 7);
  throwsQuery('amount~5', 'missing operator after "amount"', 0);
  throwsQuery('nope', 'unknown field "nope"', 0);
});

test('errors: quoting', () => {
  throwsQuery('seq>1 ref="abc', 'unterminated quoted value', 6);
  throwsQuery('ref="ab\\', 'unterminated quoted value', 0);
  throwsQuery('ref="a\\nb"', 'invalid escape "\\n"', 0);
  throwsQuery('ref="abc"x', 'unexpected character after quoted value', 0);
  throwsQuery('type=A ref=ab"c"', 'unexpected quote', 7);
});

test('errors: empty values, unsupported operators and lists', () => {
  throwsQuery('type=', 'missing value for "type"', 0);
  throwsQuery('seq>1 ref=""', 'missing value for "ref"', 6);
  throwsQuery('type>a', 'operator ">" is not supported for "type"', 0);
  throwsQuery('ref<=x', 'operator "<=" is not supported for "ref"', 0);
  throwsQuery('sort>=seq', 'operator ">=" is not supported for "sort"', 0);
  throwsQuery('limit!=3', 'operator "!=" is not supported for "limit"', 0);
  throwsQuery('amount=1,2', '"amount" does not accept a list', 0);
  throwsQuery('sort=seq,at', '"sort" does not accept a list', 0);
  throwsQuery('type=a,,b', 'empty item in list for "type"', 0);
  throwsQuery('account=a,', 'empty item in list for "account"', 0);
  throwsQuery('ref=,a', 'empty item in list for "ref"', 0);
});

test('errors: duplicates and invalid values', () => {
  throwsQuery('sort=seq sort=at', 'duplicate "sort"', 9);
  throwsQuery('limit=1 limit=x', 'duplicate "limit"', 8);
  throwsQuery('amount=abc', 'invalid amount "abc"', 0);
  throwsQuery('amount="1.234"', 'invalid amount "1.234"', 0);
  for (const bad of ['2026-02-30', '2026-13-01', '2026-01-01T24:00Z', '2026-01-01T10:00', '2026-01-01T10:00:00.12Z', '2026-1-1', '2026-01-01T10:60Z']) {
    throwsQuery(`at>${bad}`, `invalid date "${bad}"`, 0);
  }
  throwsQuery('seq>-1', 'invalid seq "-1"', 0);
  throwsQuery('seq=1.5', 'invalid seq "1.5"', 0);
  for (const bad of ['0', '1001', 'ten', '-1']) {
    throwsQuery(`limit=${bad}`, `invalid limit "${bad}"`, 0);
  }
  throwsQuery('sort=balance', 'invalid sort field "balance"', 0);
  throwsQuery('sort=--seq', 'invalid sort field "--seq"', 0);
});

test('errors are reported for the first bad term, left to right', () => {
  throwsQuery('amount>x type=', 'invalid amount "x"', 0);
  throwsQuery('type=A  limit=0 owner=x', 'invalid limit "0"', 8);
});

test('ledger.search and ledger.summarize use the query language', () => {
  assert.deepEqual(ledger.search('account=acc-2 sort=-amount').map((e) => e.seq), [6, 4, 7, 2]);
  assert.deepEqual(ledger.summarize('account=acc-2 limit=1'), { count: 4, net: 4_250, accounts: ['acc-2'] });
  assert.deepEqual(ledger.summarize('type=TransferSent,TransferReceived'), { count: 2, net: 0, accounts: ['acc-1', 'acc-2'] });
  assert.throws(() => ledger.search('at>yesterday'), { name: 'QueryError', message: 'invalid date "yesterday"', position: 0 });
});
