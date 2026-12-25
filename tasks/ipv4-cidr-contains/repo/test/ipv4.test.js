import test from 'node:test';
import assert from 'node:assert/strict';
import { parseIPv4, formatIPv4 } from '../src/ipv4.js';
import { cidrContains } from '../src/cidr.js';

test('parses valid addresses', () => {
  assert.equal(parseIPv4('10.0.0.1'), 167772161);
  assert.equal(parseIPv4('0.0.0.0'), 0);
});
test('round-trips through formatIPv4', () => {
  assert.equal(formatIPv4(parseIPv4('192.168.1.20')), '192.168.1.20');
});
test('rejects leading zeros', () => {
  assert.throws(() => parseIPv4('10.01.0.1'), SyntaxError);
});
test('cidrContains basic', () => {
  assert.equal(cidrContains('192.168.1.0/24', '192.168.1.77'), true);
  assert.equal(cidrContains('192.168.1.0/24', '192.168.2.1'), false);
});
