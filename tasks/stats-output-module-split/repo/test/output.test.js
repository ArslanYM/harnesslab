import test from 'node:test';
import assert from 'node:assert/strict';
import { render, OutputError } from '../src/output.js';
import { run } from '../src/cli.js';

const ROWS = [
  { host: 'web-1', bytes: 1536, ms: 850, ok: 0.5 },
  { host: 'db-1', bytes: 3221225472, ms: 125000, ok: 1 },
];
const COLS = [{ key: 'host' }, { key: 'bytes', format: 'bytes' }, { key: 'ms', label: 'latency', format: 'duration' }, { key: 'ok', format: 'percent' }];

test('text table', () => {
  assert.equal(
    render(ROWS, { columns: COLS }),
    'host     bytes  latency      ok\n' +
      '-----  -------  -------  ------\n' +
      'web-1  1.5 KiB    850ms   50.0%\n' +
      'db-1   3.0 GiB   2m 05s  100.0%\n',
  );
});

test('unknown output format is an OutputError', () => {
  assert.throws(() => render(ROWS, { format: 'yaml' }), OutputError);
});

test('qstat end to end', () => {
  let out = '';
  const csv = 'svc,ms\napi,100\napi,300\nweb,50\n';
  const code = run(['--field', 'ms', '--by', 'svc', '--stats', 'count,mean', '--unit', 'duration', '--output', 'csv', 'x.csv'], {
    readFile: () => csv,
    stdout: { write: s => { out += s; } },
    stderr: { write: () => {} },
  });
  assert.equal(code, 0);
  assert.equal(out, 'svc,count,mean,share\napi,2,200,0.8888888888888888\nweb,1,50,0.1111111111111111\n');
});
