import test from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs } from '../src/args.js';
import { createLogger } from '../src/logger.js';

test('parses command and output', () => {
  const a = parseArgs(['build', '-o', 'out']);
  assert.equal(a.command, 'build');
  assert.equal(a.output, 'out');
});

test('-v sets verbose to 1', () => {
  const a = parseArgs(['build', '-v']);
  assert.equal(a.verbose, 1);
  assert.equal(a.quiet, false);
});

test('default logger level hides debug lines', () => {
  const lines = [];
  const log = createLogger({ write: l => lines.push(l) });
  log.info('hello');
  log.debug('hidden');
  assert.deepEqual(lines, ['[info] hello']);
});
