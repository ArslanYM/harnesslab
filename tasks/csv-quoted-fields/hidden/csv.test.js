import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCSV } from '../src/csv.js';
import { parseRecords, sumColumn } from '../src/report.js';

test('commas inside quoted fields are part of the value', () => {
  assert.deepEqual(parseCSV('"a,b",c\nx,"1,2,3"'), [['a,b', 'c'], ['x', '1,2,3']]);
});

test('doubled quotes inside a quoted field become one quote', () => {
  assert.deepEqual(parseCSV('"say ""hi""",ok'), [['say "hi"', 'ok']]);
  assert.deepEqual(parseCSV('""""'), [['"']]);
});

test('empty fields are kept in every position', () => {
  assert.deepEqual(parseCSV('a,,b'), [['a', '', 'b']]);
  assert.deepEqual(parseCSV('a,b,'), [['a', 'b', '']]);
  assert.deepEqual(parseCSV(',a'), [['', 'a']]);
  assert.deepEqual(parseCSV('"",x'), [['', 'x']]);
});

test('quoted fields may contain line breaks', () => {
  assert.deepEqual(parseCSV('id,note\n1,"line one\nline two"\n2,plain'), [
    ['id', 'note'],
    ['1', 'line one\nline two'],
    ['2', 'plain'],
  ]);
});

test('CRLF line endings and a single trailing line break', () => {
  assert.deepEqual(parseCSV('a,b\r\n1,2\r\n'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(parseCSV('a,b\n1,2\n'), [['a', 'b'], ['1', '2']]);
});

test('spaces are not trimmed and empty input gives no rows', () => {
  assert.deepEqual(parseCSV(' a , b '), [[' a ', ' b ']]);
  assert.deepEqual(parseCSV(''), []);
});

test('parseRecords handles quoted fields and empty cells', () => {
  const text = 'region,rep,amount,note\nEU,"Smith, Jo",120,"said ""yes"""\nUS,Lee,,\n';
  assert.deepEqual(parseRecords(text), [
    { region: 'EU', rep: 'Smith, Jo', amount: '120', note: 'said "yes"' },
    { region: 'US', rep: 'Lee', amount: '', note: '' },
  ]);
});

test('sumColumn treats empty cells as 0 and survives quoted commas', () => {
  const text = 'rep,amount\n"Smith, Jo",120\nLee,\n"Ng, A",30.5\n';
  assert.equal(sumColumn(text, 'amount'), 150.5);
});
