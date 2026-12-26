import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../src/cli.js';
import { parseCsv } from '../src/csv.js';
import { formatNumber } from '../src/format.js';

function exec(argv, files) {
  let out = '';
  let err = '';
  const code = run(argv, {
    readFile: p => {
      if (!(p in files)) throw new Error('ENOENT');
      return files[p];
    },
    stdout: { write: s => { out += s; } },
    stderr: { write: s => { err += s; } },
  });
  return { code, out, err };
}

// ── CRLF line endings ──────────────────────────────────────────────────────

test('CRLF: grouping on the last column', () => {
  const csv = 'amount,region\r\n10,west\r\n5,east\r\n2.5,west\r\n';
  const r = exec(['-g', 'region', '-m', 'sum:amount', '-o', 'csv', 'sales.csv'], { 'sales.csv': csv });
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, 'region,sum(amount)\neast,5.00\nwest,12.50\n');
});

test('CRLF: file without a trailing newline groups the last line with the others', () => {
  const csv = 'amount,region\r\n1,west\r\n2,west';
  const r = exec(['-g', 'region', '-o', 'csv', 'a.csv'], { 'a.csv': csv });
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, 'region,count\nwest,2\n');
});

test('CRLF: a quoted last field is accepted and has no trailing carriage return', () => {
  const { headers, records } = parseCsv('id,name\r\n1,"Smith, J"\r\n2,"Doe"\r\n');
  assert.deepEqual(headers, ['id', 'name']);
  assert.deepEqual(records, [{ id: '1', name: 'Smith, J' }, { id: '2', name: 'Doe' }]);
});

test('CRLF: line break inside a quoted field is kept verbatim', () => {
  const { records } = parseCsv('id,note\r\n1,"line one\r\nline two"\r\n2,x\r\n');
  assert.deepEqual(records, [{ id: '1', note: 'line one\r\nline two' }, { id: '2', note: 'x' }]);
});

test('CRLF: empty lines are skipped', () => {
  const { records } = parseCsv('a,b\r\n1,2\r\n\r\n3,4\r\n\r\n');
  assert.deepEqual(records, [{ a: '1', b: '2' }, { a: '3', b: '4' }]);
});

test('whitespace inside data fields is preserved (only headers are trimmed)', () => {
  const { headers, records } = parseCsv(' a , b \r\n x ,y \r\n');
  assert.deepEqual(headers, ['a', 'b']);
  assert.deepEqual(records, [{ a: ' x ', b: 'y ' }]);
});

test('LF and mixed line endings still work', () => {
  const { records } = parseCsv('k,v\n1,a\r\n2,b\n3,c');
  assert.deepEqual(records.map(r => r.v), ['a', 'b', 'c']);
});

// ── avg ignores blanks ─────────────────────────────────────────────────────

test('avg ignores blank and non-numeric cells', () => {
  const csv = 'team,score\na,10\na,\na,20\nb,n/a\nb,6\n';
  const r = exec(['-g', 'team', '-m', 'avg:score', '-o', 'csv', 's.csv'], { 's.csv': csv });
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, 'team,avg(score)\na,15.00\nb,6.00\n');
});

test('avg of a group with no numeric values is empty in every output format', () => {
  const csv = 'team,score\na,\na,x\nb,4\n';
  const files = { 's.csv': csv };
  const json = exec(['-g', 'team', '-m', 'avg:score', '-o', 'json', 's.csv'], files);
  assert.deepEqual(JSON.parse(json.out), [{ team: 'a', 'avg(score)': null }, { team: 'b', 'avg(score)': 4 }]);
  const csvOut = exec(['-g', 'team', '-m', 'avg:score', '-o', 'csv', 's.csv'], files);
  assert.equal(csvOut.out, 'team,avg(score)\na,\nb,4.00\n');
  const table = exec(['-g', 'team', '-m', 'avg:score', 's.csv'], files);
  assert.equal(table.out, 'team  avg(score)\n----  ----------\na              -\nb           4.00\n');
});

test('avg of JSON input skips null values', () => {
  const json = JSON.stringify([{ k: 'x', v: 3 }, { k: 'x', v: null }, { k: 'x' }, { k: 'x', v: 5 }]);
  const r = exec(['-g', 'k', '-m', 'avg:v', '-o', 'json', 'd.json'], { 'd.json': json });
  assert.deepEqual(JSON.parse(r.out), [{ k: 'x', 'avg(v)': 4 }]);
});

// ── negative number formatting ─────────────────────────────────────────────

test('formatNumber groups negative numbers correctly', () => {
  assert.equal(formatNumber(-123456.5), '-123,456.50');
  assert.equal(formatNumber(-100), '-100.00');
  assert.equal(formatNumber(-100, 0), '-100');
  assert.equal(formatNumber(-1234.5), '-1,234.50');
  assert.equal(formatNumber(-999999.999), '-1,000,000.00');
});

test('formatNumber is unchanged for positive numbers and zero', () => {
  assert.equal(formatNumber(1234567.891), '1,234,567.89');
  assert.equal(formatNumber(123456, 0), '123,456');
  assert.equal(formatNumber(-0.001), '0.00');
  assert.equal(formatNumber(12.5, 2, { grouping: false }), '12.50');
});

test('table output shows negative totals with correct separators', () => {
  const csv = 'acct,delta\nops,-400000\nops,-23456.5\nhr,250\n';
  const r = exec(['-g', 'acct', '-m', 'sum:delta', 'd.csv'], { 'd.csv': csv });
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, 'acct   sum(delta)\n----  -----------\nhr         250.00\nops   -423,456.50\n');
});

test('end to end: CRLF file with blanks, negatives and avg', () => {
  const csv = 'delta,acct\r\n-150000,ops\r\n,ops\r\n-150000,ops\r\n7,hr\r\n';
  const r = exec(['-g', 'acct', '-m', 'avg:delta,count', '-s', 'count:desc', 'd.csv'], { 'd.csv': csv });
  assert.equal(r.code, 0, r.err);
  assert.equal(
    r.out,
    'acct   avg(delta)  count\n----  -----------  -----\nops   -150,000.00      3\nhr           7.00      1\n',
  );
});
