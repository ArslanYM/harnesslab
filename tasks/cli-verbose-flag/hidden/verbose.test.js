import test from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs } from '../src/args.js';
import { createLogger, resolveLevel } from '../src/logger.js';
import { run } from '../src/cli.js';

test('verbose defaults to 0 and quiet to false', () => {
  const a = parseArgs(['build']);
  assert.equal(a.verbose, 0);
  assert.equal(a.quiet, false);
});

test('-v, --verbose and -vv clusters are counted and repeatable', () => {
  assert.equal(parseArgs(['build', '-vv']).verbose, 2);
  assert.equal(parseArgs(['-v', 'build', '--verbose']).verbose, 2);
  assert.equal(parseArgs(['build', '-vvv', '-v']).verbose, 4);
  assert.equal(parseArgs(['build', '-v', '-o', 'x']).output, 'x');
});

test('--quiet and -q set quiet', () => {
  assert.equal(parseArgs(['build', '--quiet']).quiet, true);
  assert.equal(parseArgs(['-q', 'build']).quiet, true);
});

test('other unknown short options still throw', () => {
  assert.throws(() => parseArgs(['build', '-vx']), { message: 'Unknown option: -vx' });
});

test('resolveLevel: quiet wins, verbose is capped at 2', () => {
  assert.equal(resolveLevel({ verbose: 0, quiet: false }), 0);
  assert.equal(resolveLevel({ verbose: 1, quiet: false }), 1);
  assert.equal(resolveLevel({ verbose: 5, quiet: false }), 2);
  assert.equal(resolveLevel({ verbose: 3, quiet: true }), -1);
  assert.equal(resolveLevel(parseArgs(['build', '--quiet', '-vv'])), -1);
  assert.equal(resolveLevel(parseArgs(['build', '-vv', '-q'])), -1);
});

function capture(level) {
  const lines = [];
  const log = createLogger({ level, write: l => lines.push(l) });
  log.error('e'); log.warn('w'); log.info('i'); log.debug('d'); log.trace('t');
  return lines;
}

test('logger filters by level', () => {
  assert.deepEqual(capture(-1), ['[error] e']);
  assert.deepEqual(capture(0), ['[error] e', '[warn] w', '[info] i']);
  assert.deepEqual(capture(1), ['[error] e', '[warn] w', '[info] i', '[debug] d']);
  assert.deepEqual(capture(2), ['[error] e', '[warn] w', '[info] i', '[debug] d', '[trace] t']);
  assert.deepEqual(capture(undefined), ['[error] e', '[warn] w', '[info] i']);
});

test('run respects -v / -vv', () => {
  const lines = [];
  assert.equal(run(['build', '-v'], { write: l => lines.push(l) }), 0);
  assert.deepEqual(lines, ['[debug] output directory: dist', '[info] built to dist']);
  const more = [];
  run(['build', '-vv', 'a'], { write: l => more.push(l) });
  assert.deepEqual(more, ['[debug] output directory: dist', '[trace] positionals: ["a"]', '[info] built to dist']);
});

test('run respects --quiet but still prints errors', () => {
  const lines = [];
  assert.equal(run(['clean', '--quiet', '-v'], { write: l => lines.push(l) }), 0);
  assert.deepEqual(lines, []);
  const errs = [];
  assert.equal(run(['deploy', '-q'], { write: l => errs.push(l) }), 1);
  assert.deepEqual(errs, ['[error] unknown command: deploy']);
});
