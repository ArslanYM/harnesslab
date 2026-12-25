import test from 'node:test';
import assert from 'node:assert/strict';
import { parseIPv4 } from '../src/ipv4.js';
import { cidrContains, mergeCidrs } from '../src/cidr.js';

test('parseIPv4 returns unsigned 32-bit numbers', () => {
  assert.equal(parseIPv4('255.255.255.255'), 4294967295);
  assert.equal(parseIPv4('128.0.0.0'), 2147483648);
  assert.equal(parseIPv4('1.2.3.4'), 16909060);
});
test('parseIPv4 rejects malformed strings with SyntaxError', () => {
  for (const bad of ['1.2.3', '1.2.3.4.5', '1..2.3', '256.0.0.1', '01.2.3.4', '1.2.3.00',
    ' 1.2.3.4', '1.2.3.4 ', '1.2.3.-4', '+1.2.3.4', '1.2.3.0x1', '1e1.2.3.4', '', 'a.b.c.d', '1.2.3.4.']) {
    assert.throws(() => parseIPv4(bad), SyntaxError, `expected SyntaxError for ${JSON.stringify(bad)}`);
  }
});
test('parseIPv4 throws TypeError for non-strings', () => {
  assert.throws(() => parseIPv4(167772161), TypeError);
  assert.throws(() => parseIPv4(null), TypeError);
});
test('cidrContains handles /0 and /32', () => {
  assert.equal(cidrContains('0.0.0.0/0', '255.255.255.255'), true);
  assert.equal(cidrContains('0.0.0.0/0', '0.0.0.0'), true);
  assert.equal(cidrContains('10.1.2.3/32', '10.1.2.3'), true);
  assert.equal(cidrContains('10.1.2.3/32', '10.1.2.4'), false);
});
test('cidrContains works for high addresses and odd prefixes', () => {
  assert.equal(cidrContains('128.0.0.0/1', '200.1.1.1'), true);
  assert.equal(cidrContains('128.0.0.0/1', '127.255.255.255'), false);
  assert.equal(cidrContains('172.16.0.0/12', '172.31.255.255'), true);
  assert.equal(cidrContains('172.16.0.0/12', '172.32.0.0'), false);
});
test('cidrContains rejects host bits with RangeError', () => {
  assert.throws(() => cidrContains('10.0.0.1/24', '10.0.0.5'), RangeError);
  assert.throws(() => cidrContains('192.168.1.0/16', '192.168.1.1'), RangeError);
});
test('cidrContains rejects malformed CIDRs and IPs', () => {
  for (const bad of ['10.0.0.0', '10.0.0.0/', '10.0.0.0/33', '10.0.0.0/08', '10.0.0.0/-1', '10.0.0.0/ 8', '10.0.0.0/8/8', '010.0.0.0/8']) {
    assert.throws(() => cidrContains(bad, '10.0.0.1'), SyntaxError, `expected SyntaxError for ${bad}`);
  }
  assert.throws(() => cidrContains('10.0.0.0/8', '10.0.0.256'), SyntaxError);
  assert.throws(() => cidrContains(42, '10.0.0.1'), TypeError);
  assert.throws(() => cidrContains('10.0.0.0/8', 42), TypeError);
});
test('mergeCidrs removes duplicates and contained blocks, sorted', () => {
  assert.deepEqual(mergeCidrs([]), []);
  assert.deepEqual(
    mergeCidrs(['192.168.0.0/16', '10.0.0.0/8', '10.20.0.0/16', '10.0.0.0/8', '192.168.5.0/24']),
    ['10.0.0.0/8', '192.168.0.0/16']
  );
});
test('mergeCidrs combines aligned neighbours only', () => {
  assert.deepEqual(mergeCidrs(['10.0.0.128/25', '10.0.0.0/25']), ['10.0.0.0/24']);
  assert.deepEqual(mergeCidrs(['10.0.0.0/24', '10.0.1.0/24', '10.0.2.0/23']), ['10.0.0.0/22']);
  assert.deepEqual(mergeCidrs(['10.0.1.0/24', '10.0.2.0/24']), ['10.0.1.0/24', '10.0.2.0/24']);
  assert.deepEqual(mergeCidrs(['0.0.0.0/1', '128.0.0.0/1']), ['0.0.0.0/0']);
});
test('mergeCidrs validates entries', () => {
  assert.throws(() => mergeCidrs(['10.0.0.0/8', '10.0.0.1/24']), RangeError);
  assert.throws(() => mergeCidrs(['10.0.0.0/8', 'nope']), SyntaxError);
});
