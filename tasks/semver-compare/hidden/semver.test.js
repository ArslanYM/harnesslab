import test from 'node:test';
import assert from 'node:assert/strict';
import { compareSemver, sortVersions } from '../src/semver.js';

test('core parts compare numerically and results are exactly -1/0/1', () => {
  assert.equal(compareSemver('1.10.0', '1.9.0'), 1);
  assert.equal(compareSemver('1.9.0', '1.10.0'), -1);
  assert.equal(compareSemver('0.0.1', '0.0.20'), -1);
  assert.equal(compareSemver('3.0.0', '2.50.100'), 1);
  assert.equal(compareSemver('4.5.6', '4.5.6'), 0);
});

test('pre-release precedence chain from the spec', () => {
  const chain = [
    '1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta',
    '1.0.0-beta.2', '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0',
  ];
  for (let i = 0; i < chain.length - 1; i++) {
    assert.equal(compareSemver(chain[i], chain[i + 1]), -1, `${chain[i]} < ${chain[i + 1]}`);
    assert.equal(compareSemver(chain[i + 1], chain[i]), 1, `${chain[i + 1]} > ${chain[i]}`);
  }
});

test('numeric identifiers are lower than alphanumeric ones', () => {
  assert.equal(compareSemver('1.0.0-999', '1.0.0-a'), -1);
  assert.equal(compareSemver('1.0.0-rc.1', '1.0.0-rc.x'), -1);
  assert.equal(compareSemver('1.0.0-0a', '1.0.0-1'), 1);
  assert.equal(compareSemver('1.0.0-Beta', '1.0.0-alpha'), -1);
});

test('build metadata is ignored for precedence', () => {
  assert.equal(compareSemver('1.0.0+build.1', '1.0.0+build.2'), 0);
  assert.equal(compareSemver('1.0.0-rc.1+001', '1.0.0-rc.1'), 0);
  assert.equal(compareSemver('1.0.0+zzz', '1.0.1+aaa'), -1);
});

test('invalid versions throw TypeError with the stated message', () => {
  const bad = [
    '1.2', '1.2.3.4', 'v1.2.3', '01.2.3', '1.02.3', ' 1.2.3', '1.2.3 ',
    '1.2.3-', '1.2.3+', '1.0.0-a..b', '1.0.0-01', '1.0.0-rc.007', '1.0.0+b@d', '',
  ];
  for (const v of bad) {
    assert.throws(() => compareSemver(v, '1.0.0'), { name: 'TypeError', message: `Invalid version: ${v}` }, v);
    assert.throws(() => compareSemver('1.0.0', v), { name: 'TypeError', message: `Invalid version: ${v}` }, v);
  }
  assert.throws(() => compareSemver(1, '1.0.0'), { name: 'TypeError', message: 'Invalid version: 1' });
  assert.throws(() => compareSemver('1.0.0', null), { name: 'TypeError', message: 'Invalid version: null' });
});

test('edge-valid syntax is accepted', () => {
  assert.equal(compareSemver('0.0.0', '0.0.0'), 0);
  assert.equal(compareSemver('1.0.0-x-y.0', '1.0.0-x-y.0+007'), 0);
  assert.equal(compareSemver('1.0.0+0.01', '1.0.0'), 0);
});

test('sortVersions sorts ascending without mutating the input', () => {
  const input = ['1.0.0', '1.0.0-rc.1', '0.9.12', '1.0.0-beta.11', '1.0.0-beta.2', '10.0.0', '2.0.0'];
  const copy = [...input];
  const out = sortVersions(input);
  assert.notEqual(out, input);
  assert.deepEqual(input, copy);
  assert.deepEqual(out, ['0.9.12', '1.0.0-beta.2', '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0', '2.0.0', '10.0.0']);
});

test('sortVersions is stable for equal precedence', () => {
  const out = sortVersions(['1.0.0+b', '0.1.0', '1.0.0+a', '1.0.0', '1.0.0+c']);
  assert.deepEqual(out, ['0.1.0', '1.0.0+b', '1.0.0+a', '1.0.0', '1.0.0+c']);
});

test('sortVersions throws on any invalid element', () => {
  assert.throws(() => sortVersions(['1.0.0', 'v2.0.0']), { name: 'TypeError', message: 'Invalid version: v2.0.0' });
});
