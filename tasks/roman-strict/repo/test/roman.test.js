import test from 'node:test';
import assert from 'node:assert/strict';
import { toRoman, fromRoman } from '../src/roman.js';

test('toRoman converts basic values', () => {
  assert.equal(toRoman(1), 'I');
  assert.equal(toRoman(4), 'IV');
  assert.equal(toRoman(1994), 'MCMXCIV');
});

test('fromRoman parses a canonical numeral', () => {
  assert.equal(fromRoman('XLII'), 42);
});

test('fromRoman rejects IIII', () => {
  assert.throws(() => fromRoman('IIII'), RangeError);
});
