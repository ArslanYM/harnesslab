import test from 'node:test';
import assert from 'node:assert/strict';
import { compileFilter } from '../src/filter.js';
import { run } from '../src/cli.js';

const LEDGER = [
  'date,payee,category,amount',
  '2026-01-03,Acme Corp,office,120.50',
  '2026-01-04,Bean Bar,food,4.20',
  '2026-01-09,Acme Corp,office,80',
  '2026-01-12,Rail Co,travel,310',
  '',
].join('\n');

function exec(argv) {
  let out = '';
  let err = '';
  const code = run(argv, {
    readFile: () => LEDGER,
    stdout: { write: s => { out += s; } },
    stderr: { write: s => { err += s; } },
  });
  return { code, out, err };
}

test('numeric comparison on a field', () => {
  const big = compileFilter('amount > 100');
  assert.equal(big({ amount: '120.50' }), true);
  assert.equal(big({ amount: '80' }), false);
});

test('and binds tighter than or', () => {
  const f = compileFilter('category = "travel" or category = "office" and amount < 100');
  assert.equal(f({ category: 'travel', amount: '310' }), true);
  assert.equal(f({ category: 'office', amount: '120.50' }), false);
  assert.equal(f({ category: 'office', amount: '80' }), true);
});

test('ledger --where filters rows before summarizing', () => {
  const r = exec(['--where', 'amount >= 80', '--by', 'payee', '--sum', 'amount', '-f', 'csv', 'ledger.csv']);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, 'payee,count,total amount\nAcme Corp,2,200.50\nRail Co,1,310\n');
});
