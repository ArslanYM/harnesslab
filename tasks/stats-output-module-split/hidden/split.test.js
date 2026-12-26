import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as entry from '../src/output.js';
import { OutputError as ErrorsOutputError } from '../src/output/errors.js';
import * as values from '../src/output/values.js';
import * as columns from '../src/output/columns.js';
import { renderText } from '../src/output/text.js';
import { renderMarkdown, renderHtml, escapeHtml } from '../src/output/markup.js';
import { renderCsv, renderJson, escapeCsv } from '../src/output/data.js';
import { run } from '../src/cli.js';

const { render, FORMATS, OutputError, registerFormat } = entry;
const { formatNumber, formatPercent, formatBytes, formatDuration, formatCell, isKnownFormat, isNumericFormat } = values;
const { normalizeColumns, truncate, computeWidths, pad, formatRows } = columns;

const outputError = code => err => err instanceof OutputError && err instanceof ErrorsOutputError && err.code === code;

// ── structure ────────────────────────────────────────────────────────────────

test('src/output.js keeps its public API and re-exports the one OutputError class', () => {
  assert.deepEqual(Object.keys(entry).sort(), ['FORMATS', 'OutputError', 'registerFormat', 'render']);
  assert.equal(OutputError, ErrorsOutputError);
  assert.equal(registerFormat, values.registerFormat);
  assert.deepEqual(FORMATS, ['text', 'markdown', 'html', 'csv', 'json']);
  assert.ok(Object.isFrozen(FORMATS));
  const e = new OutputError('boom');
  assert.equal(e.name, 'OutputError');
  assert.equal(e.code, 'EOUTPUT');
  assert.equal(new OutputError('x', 'EX').code, 'EX');
});

test('helpers are no longer defined in src/output.js and the new modules do not import it', async () => {
  const src = await readFile(new URL('../src/output.js', import.meta.url), 'utf8');
  for (const name of ['formatNumber', 'formatBytes', 'formatDuration', 'formatCell', 'normalizeColumns', 'truncate',
    'renderText', 'renderMarkdown', 'renderHtml', 'escapeHtml', 'renderCsv', 'renderJson', 'escapeCsv', 'registerFormat']) {
    assert.doesNotMatch(src, new RegExp(`function\\s+${name}\\b`), `${name} still defined in output.js`);
  }
  assert.doesNotMatch(src, /class\s+OutputError/);
  for (const f of ['errors', 'values', 'columns', 'text', 'markup', 'data']) {
    const mod = await readFile(new URL(`../src/output/${f}.js`, import.meta.url), 'utf8');
    assert.doesNotMatch(mod, /from\s+['"]\.\.\/output(\.js)?['"]/, `${f}.js imports ../output.js`);
  }
});

// ── values ───────────────────────────────────────────────────────────────────

test('formatNumber, formatPercent', () => {
  assert.equal(formatNumber(1234567.891), '1,234,567.89');
  assert.equal(formatNumber(-1234.5, { decimals: 1 }), '-1,234.5');
  assert.equal(formatNumber(-0.001), '0.00');
  assert.equal(formatNumber(999.999, { decimals: 0 }), '1,000');
  assert.equal(formatNumber(1234.5, { thousands: false }), '1234.50');
  assert.equal(formatNumber('12'), '');
  assert.equal(formatNumber(NaN), '');
  assert.equal(formatPercent(0.125), '12.5%');
  assert.equal(formatPercent(12.3456, 2), '1,234.56%');
  assert.equal(formatPercent(Infinity), '');
});

test('formatBytes, formatDuration', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1023), '1023 B');
  assert.equal(formatBytes(1024), '1.0 KiB');
  assert.equal(formatBytes(1536), '1.5 KiB');
  assert.equal(formatBytes(-5 * 1024 ** 2), '-5.0 MiB');
  assert.equal(formatBytes(3 * 1024 ** 5), '3072.0 TiB');
  assert.equal(formatDuration(999.4), '999ms');
  assert.equal(formatDuration(1250), '1.25s');
  assert.equal(formatDuration(1500), '1.5s');
  assert.equal(formatDuration(2000), '2s');
  assert.equal(formatDuration(125000), '2m 05s');
  assert.equal(formatDuration(3_725_000), '1h 02m');
  assert.equal(formatDuration(-850), '-850ms');
  assert.equal(formatDuration('5'), '');
});

test('formatCell for every built-in format, and unknown formats', () => {
  assert.equal(formatCell(null, 'number'), '');
  assert.equal(formatCell(undefined), '');
  assert.equal(formatCell('abc'), 'abc');
  assert.equal(formatCell(3.14159), '3.14');
  assert.equal(formatCell(3.14159, 'number', { decimals: 3 }), '3.142');
  assert.equal(formatCell(1234.6, 'integer'), '1,235');
  assert.equal(formatCell(0.5, 'percent'), '50.0%');
  assert.equal(formatCell(0.5, 'percent', { decimals: 0 }), '50%');
  assert.equal(formatCell(2048, 'bytes'), '2.0 KiB');
  assert.equal(formatCell(61000, 'duration'), '1m 01s');
  assert.equal(formatCell('n/a', 'bytes'), 'n/a');
  assert.throws(() => formatCell(1, 'hex'), outputError('EFORMAT'));
  assert.throws(() => formatCell(1, 'hex'), { message: 'Unknown format "hex"' });
});

test('one shared custom-format registry, whichever module registers', () => {
  registerFormat('hex-split', v => `0x${v.toString(16)}`, { numeric: true });
  assert.equal(isKnownFormat('hex-split'), true);
  assert.equal(isNumericFormat('hex-split'), true);
  assert.equal(isNumericFormat('text'), false);
  assert.equal(isNumericFormat('bytes'), true);
  assert.equal(formatCell(255, 'hex-split'), '0xff');
  values.registerFormat('shout-split', v => String(v).toUpperCase());
  assert.equal(isNumericFormat('shout-split'), false);
  const out = render([{ n: 255, s: 'hi' }], { columns: [{ key: 'n', format: 'hex-split' }, { key: 's', format: 'shout-split' }] });
  assert.equal(out, '   n  s\n----  --\n0xff  HI\n');
  assert.throws(() => registerFormat('bytes', String), outputError('EFORMAT'));
  assert.throws(() => registerFormat('Bad Name', String), { message: 'Invalid format name "Bad Name"' });
  assert.throws(() => registerFormat('nofn', 'x'), { message: 'Format "nofn" needs a function' });
});

// ── columns ──────────────────────────────────────────────────────────────────

test('normalizeColumns inference and defaults', () => {
  const rows = [{ a: null, b: 'x', c: 1 }, { a: 2.5, b: 'y', c: 2 }];
  assert.deepEqual(normalizeColumns(undefined, rows), [
    { key: 'a', label: 'a', format: 'number', align: 'right' },
    { key: 'b', label: 'b', format: 'text', align: 'left' },
    { key: 'c', label: 'c', format: 'number', align: 'right' },
  ]);
  assert.deepEqual(normalizeColumns([], []), []);
  const spec = { key: 'c', label: 'C', format: 'duration', maxWidth: 4 };
  assert.deepEqual(normalizeColumns(['b', spec], rows), [
    { key: 'b', label: 'b', format: 'text', align: 'left' },
    { key: 'c', label: 'C', format: 'duration', maxWidth: 4, align: 'right' },
  ]);
  assert.equal(spec.align, undefined, 'input column objects are not mutated');
  assert.equal(normalizeColumns([{ key: 'z' }], rows)[0].format, 'text');
});

test('normalizeColumns errors', () => {
  assert.throws(() => normalizeColumns(['a', 'a'], []), err => outputError('ECOLUMN')(err) && err.message === 'Duplicate column "a"');
  assert.throws(() => normalizeColumns([{ label: 'x' }], []), { message: 'Every column needs a non-empty key' });
  assert.throws(() => normalizeColumns([{ key: 'a', align: 'top' }], []), outputError('ECOLUMN'));
  assert.throws(() => normalizeColumns([{ key: 'a', maxWidth: 1 }], []), {
    message: 'maxWidth for column "a" must be an integer >= 2',
  });
  assert.throws(() => normalizeColumns([{ key: 'a', format: 'nope' }], []), err =>
    outputError('EFORMAT')(err) && err.message === 'Unknown format "nope" for column "a"');
});

test('truncate, computeWidths, pad, formatRows', () => {
  assert.equal(truncate('abcdef', 4), 'abc…');
  assert.equal(truncate('abcd', 4), 'abcd');
  assert.equal(truncate('abcdef', undefined), 'abcdef');
  assert.deepEqual(computeWidths([{ label: 'id' }, { label: 'n', maxWidth: 3 }], [['1', 'abcdef'], ['12345', 'x']]), [5, 3]);
  assert.equal(pad('ab', 6, 'center'), '  ab  ');
  assert.equal(pad('ab', 5, 'center'), ' ab  ');
  assert.equal(pad('ab', 4, 'right'), '  ab');
  assert.equal(pad('abcdef', 3, 'left'), 'abcdef');
  const cols = normalizeColumns([{ key: 'name', maxWidth: 5 }, { key: 'size', format: 'bytes' }], []);
  assert.deepEqual(formatRows([{ name: 'gateway', size: 2048 }, { size: null }], cols), [['gate…', '2.0 KiB'], ['', '']]);
});

// ── renderers ────────────────────────────────────────────────────────────────

const ROWS = [
  { host: 'web-1', bytes: 1536, ms: 850 },
  { host: 'database-primary', bytes: null, ms: 125000 },
];
const COLS = [
  { key: 'host', maxWidth: 8 },
  { key: 'bytes', format: 'bytes', align: 'center' },
  { key: 'ms', label: 'latency', format: 'duration' },
];

test('text renderer: ascii border, truncation, alignment, errors', () => {
  const cols = normalizeColumns(COLS, ROWS);
  assert.equal(
    renderText(ROWS, cols, { border: 'ascii' }),
    '+----------+---------+---------+\n' +
      '| host     |  bytes  | latency |\n' +
      '+----------+---------+---------+\n' +
      '| web-1    | 1.5 KiB |   850ms |\n' +
      '| databas… |         |  2m 05s |\n' +
      '+----------+---------+---------+\n',
  );
  assert.equal(
    renderText([], cols, { border: 'ascii' }),
    '+------+-------+---------+\n| host | bytes | latency |\n+------+-------+---------+\n',
  );
  assert.equal(
    render(ROWS, { columns: COLS }),
    'host       bytes   latency\n--------  -------  -------\nweb-1     1.5 KiB    850ms\ndatabas…            2m 05s\n',
  );
  assert.throws(() => render(ROWS, { columns: COLS, border: 'double' }), err =>
    outputError('EOPTION')(err) && err.message === 'Unknown border style "double"');
});

test('markdown and html renderers', () => {
  const rows = [{ k: 'a|b\\c', v: 0.25 }, { k: '<x & "y">', v: null }];
  const cols = normalizeColumns([{ key: 'k', label: 'Key|1' }, { key: 'v', format: 'percent' }], rows);
  assert.equal(
    renderMarkdown(rows, cols),
    '| Key\\|1 | v |\n| :--- | ---: |\n| a\\|b\\\\c | 25.0% |\n| <x & "y"> |  |\n',
  );
  assert.equal(
    renderHtml(rows, cols),
    '<table>\n  <thead><tr><th>Key|1</th><th style="text-align:right">v</th></tr></thead>\n  <tbody>\n' +
      '    <tr><td>a|b\\c</td><td style="text-align:right">25.0%</td></tr>\n' +
      '    <tr><td>&lt;x &amp; &quot;y&quot;&gt;</td><td style="text-align:right"></td></tr>\n' +
      '  </tbody>\n</table>\n',
  );
  assert.equal(escapeHtml(`a'b`), 'a&#39;b');
  assert.equal(render([{ a: 'line1\nline2' }], { format: 'markdown' }), '| a |\n| :--- |\n| line1<br>line2 |\n');
});

test('csv and json renderers', () => {
  assert.equal(escapeCsv('a,b'), '"a,b"');
  assert.equal(escapeCsv('say "hi"'), '"say ""hi"""');
  assert.equal(escapeCsv('a;b', ';'), '"a;b"');
  assert.equal(escapeCsv('a;b'), 'a;b');
  assert.equal(escapeCsv(null), '');
  assert.equal(escapeCsv(12.5), '12.5');
  const rows = [{ name: 'x,y', size: 1536 }, { name: 'z' }];
  const cols = normalizeColumns([{ key: 'name', label: 'Name' }, { key: 'size', format: 'bytes' }], rows);
  assert.equal(renderCsv(rows, cols), 'Name,size\n"x,y",1536\nz,\n');
  assert.equal(renderCsv(rows, cols, { formatted: true, delimiter: ';' }), 'Name;size\nx,y;1.5 KiB\nz;\n');
  assert.throws(() => renderCsv(rows, cols, { delimiter: '"' }), outputError('EOPTION'));
  assert.equal(renderJson(rows, cols), '[\n  {\n    "name": "x,y",\n    "size": 1536\n  },\n  {\n    "name": "z",\n    "size": null\n  }\n]\n');
  assert.equal(render(rows, { format: 'json', columns: ['size'], indent: 0 }), '[{"size":1536},{"size":null}]\n');
});

test('render: limit, default columns and option errors', () => {
  const rows = [{ a: 1 }, { a: 2 }, { a: 3 }];
  assert.equal(render(rows, { format: 'csv', limit: 2 }), 'a\n1\n2\n');
  assert.equal(render(rows, { format: 'csv', limit: null }), 'a\n1\n2\n3\n');
  assert.equal(render(rows), '   a\n----\n1.00\n2.00\n3.00\n');
  assert.throws(() => render(rows, { format: 'yaml' }), err =>
    outputError('EOPTION')(err) && err.message === 'Unknown output format "yaml" (expected text, markdown, html, csv, json)');
  assert.throws(() => render('nope'), { message: 'rows must be an array' });
});

test('qstat end to end still renders through src/output.js', () => {
  let out = '';
  const csv = 'svc,ms\napi,100\napi,300\nweb,50\n';
  const code = run(['--field', 'ms', '--by', 'svc', '--stats', 'count,max', '--unit', 'duration', '--border', 'ascii', 'x.csv'], {
    readFile: () => csv,
    stdout: { write: s => { out += s; } },
    stderr: { write: () => {} },
  });
  assert.equal(code, 0);
  assert.equal(
    out,
    '+-----+-------+-------+-------+\n| svc | count |   max | share |\n+-----+-------+-------+-------+\n' +
      '| api |     2 | 300ms | 88.9% |\n| web |     1 |  50ms | 11.1% |\n+-----+-------+-------+-------+\n',
  );
});
