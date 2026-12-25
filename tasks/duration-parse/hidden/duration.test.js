import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDuration, formatDuration } from '../src/duration.js';

test('parses each unit and compound durations', () => {
  assert.equal(parseDuration('2d'), 172_800_000);
  assert.equal(parseDuration('3h'), 10_800_000);
  assert.equal(parseDuration('45s'), 45_000);
  assert.equal(parseDuration('0s'), 0);
  assert.equal(parseDuration('1d1h1m1s1ms'), 90_061_001);
  assert.equal(parseDuration('05m'), 300_000);
});

test('distinguishes m from ms', () => {
  assert.equal(parseDuration('1m30ms'), 60_030);
  assert.equal(parseDuration('30ms'), 30);
  assert.equal(parseDuration('2m'), 120_000);
});

test('whitespace rules', () => {
  assert.equal(parseDuration('  1h 30m  '), 5_400_000);
  assert.equal(parseDuration('1d   2h\t3m'), 93_780_000);
  for (const bad of ['1 h', '1h 3 0m', '', '   ']) {
    assert.throws(() => parseDuration(bad), { name: 'SyntaxError', message: `Invalid duration: "${bad}"` }, JSON.stringify(bad));
  }
});

test('decimals are allowed only on the last component', () => {
  assert.equal(parseDuration('1.5h'), 5_400_000);
  assert.equal(parseDuration('1h0.5m'), 3_630_000);
  assert.equal(parseDuration('2.25s'), 2_250);
  assert.equal(parseDuration('1.0005s'), 1_001);
  for (const bad of ['1.5h30m', '.5h', '5.h', '1h0.5m10s']) {
    assert.throws(() => parseDuration(bad), { name: 'SyntaxError', message: `Invalid duration: "${bad}"` }, bad);
  }
});

test('rejects wrong order, repeats, and unknown units', () => {
  for (const bad of ['30m1h', '1m1m', '1s1m', '10ms1s', '1H', '1w', '5', 'h', '1h30', '1hm', '-1h']) {
    assert.throws(() => parseDuration(bad), { name: 'SyntaxError', message: `Invalid duration: "${bad}"` }, bad);
  }
});

test('non-string input throws TypeError', () => {
  for (const v of [1000, null, undefined]) {
    assert.throws(() => parseDuration(v), { name: 'TypeError', message: 'Duration must be a string' });
  }
});

test('formatDuration produces canonical strings', () => {
  assert.equal(formatDuration(0), '0ms');
  assert.equal(formatDuration(1), '1ms');
  assert.equal(formatDuration(1500), '1s500ms');
  assert.equal(formatDuration(86_400_000), '1d');
  assert.equal(formatDuration(172_800_000), '2d');
  assert.equal(formatDuration(90_061_001), '1d1h1m1s1ms');
  assert.equal(formatDuration(3_600_001), '1h1ms');
  assert.equal(formatDuration(864_000_000), '10d');
});

test('formatDuration rejects invalid input with RangeError', () => {
  for (const v of [-1, 1.5, NaN, '1000', null]) {
    assert.throws(() => formatDuration(v), { name: 'RangeError', message: 'Duration must be a non-negative integer' }, String(v));
  }
});

test('round-trips formatDuration through parseDuration', () => {
  for (const x of [0, 1, 999, 1000, 59_999, 60_030, 3_599_999, 86_399_999, 90_061_001, 1_234_567_890]) {
    assert.equal(parseDuration(formatDuration(x)), x);
  }
});
