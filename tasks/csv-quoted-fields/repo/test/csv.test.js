import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCSV } from '../src/csv.js';

test('parses simple unquoted rows', () => {
  assert.deepEqual(parseCSV('a,b,c\n1,2,3'), [['a', 'b', 'c'], ['1', '2', '3']]);
});

test('keeps commas inside quoted fields', () => {
  assert.deepEqual(parseCSV('name,city\n"Smith, Jo",Paris'), [
    ['name', 'city'],
    ['Smith, Jo', 'Paris'],
  ]);
});
