import test from 'node:test';
import assert from 'node:assert/strict';
import { toRoman, fromRoman, isRoman } from '../src/roman.js';
import * as pkg from '../src/index.js';

test('toRoman produces canonical uppercase numerals', () => {
  const cases = { 1: 'I', 4: 'IV', 9: 'IX', 14: 'XIV', 40: 'XL', 90: 'XC', 400: 'CD', 944: 'CMXLIV', 1994: 'MCMXCIV', 2024: 'MMXXIV', 3999: 'MMMCMXCIX' };
  for (const [n, r] of Object.entries(cases)) assert.equal(toRoman(Number(n)), r);
});

test('toRoman throws TypeError for non-integers', () => {
  for (const v of ['12', 3.5, NaN, Infinity, null, undefined]) {
    assert.throws(() => toRoman(v), { name: 'TypeError', message: 'Expected an integer' }, String(v));
  }
});

test('toRoman throws RangeError outside 1..3999', () => {
  for (const v of [0, -1, 4000]) {
    assert.throws(() => toRoman(v), { name: 'RangeError', message: `Out of range: ${v}` });
  }
});

test('fromRoman round-trips every value 1..3999', () => {
  for (let n = 1; n <= 3999; n++) assert.equal(fromRoman(toRoman(n)), n);
});

test('fromRoman rejects non-canonical numerals with RangeError', () => {
  const bad = ['', 'IIII', 'VV', 'MMMM', 'IC', 'IL', 'VX', 'XM', 'IIX', 'XCX', 'DD', 'LL', 'CMC', 'xiv', 'Xiv', ' XIV', 'XIV ', 'ABC', 'X1'];
  for (const s of bad) {
    assert.throws(() => fromRoman(s), { name: 'RangeError', message: `Invalid Roman numeral: ${s}` }, JSON.stringify(s));
  }
});

test('fromRoman throws TypeError for non-strings', () => {
  for (const v of [14, null, undefined, ['X']]) {
    assert.throws(() => fromRoman(v), { name: 'TypeError', message: 'Expected a string' });
  }
});

test('isRoman reports validity without throwing', () => {
  assert.equal(isRoman('MCMXCIV'), true);
  assert.equal(isRoman('I'), true);
  assert.equal(isRoman('IIII'), false);
  assert.equal(isRoman('iv'), false);
  assert.equal(isRoman(''), false);
  assert.equal(isRoman(4), false);
  assert.equal(isRoman(undefined), false);
});

test('package entry point re-exports the converters', () => {
  assert.equal(pkg.toRoman(12), 'XII');
  assert.equal(pkg.fromRoman('XII'), 12);
  assert.equal(pkg.isRoman('XII'), true);
  assert.equal(typeof pkg.ordinal, 'function');
  assert.equal(typeof pkg.clockLabel, 'function');
});
