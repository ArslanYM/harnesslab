import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../src/cli.js';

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

test('sums a column per group (table output)', () => {
  const csv = 'region,amount\nwest,10\neast,5\nwest,2.5\n';
  const r = exec(['-g', 'region', '-m', 'sum:amount', 'sales.csv'], { 'sales.csv': csv });
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, 'region  sum(amount)\n------  -----------\neast           5.00\nwest          12.50\n');
});

test('reads newline-delimited JSON and counts rows', () => {
  const json = '{"team":"a"}\n{"team":"b"}\n{"team":"a"}\n';
  const r = exec(['-g', 'team', '-o', 'csv', 'x.ndjson'], { 'x.ndjson': json });
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, 'team,count\na,2\nb,1\n');
});

test('CSV files with Windows (CRLF) line endings work like LF files', () => {
  const csv = 'amount,region\r\n10,west\r\n5,east\r\n2.5,west\r\n';
  const r = exec(['-g', 'region', '-m', 'sum:amount', '-o', 'csv', 'sales.csv'], { 'sales.csv': csv });
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, 'region,sum(amount)\neast,5.00\nwest,12.50\n');
});
