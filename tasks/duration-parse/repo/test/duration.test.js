import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDuration, formatDuration } from '../src/duration.js';
import { isDue } from '../src/scheduler.js';

test('parses a compound duration', () => {
  assert.equal(parseDuration('1h30m15s'), 5_415_000);
  assert.equal(parseDuration('250ms'), 250);
});

test('formats a compound duration', () => {
  assert.equal(formatDuration(5_415_000), '1h30m15s');
});

test('scheduler uses parsed intervals', () => {
  const job = { every: '5m', lastRunAt: 1_000_000 };
  assert.equal(isDue(job, () => 1_000_000 + 299_999), false);
  assert.equal(isDue(job, () => 1_000_000 + 300_000), true);
});
