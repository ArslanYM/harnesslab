// Rendering reports as an aligned text table, CSV or JSON.
import { INTEGER_METRICS } from './aggregate.js';

/** Insert thousands separators into a string of digits. */
function groupThousands(digits) {
  let out = '';
  for (let i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += ',';
    out += digits[i];
  }
  return out;
}

/**
 * Format a number with a fixed number of decimals, optionally with thousands separators.
 * formatNumber(1234567.891) === '1,234,567.89'; values that round to zero never print as "-0".
 */
export function formatNumber(value, decimals = 2, { grouping = true } = {}) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  let fixed = value.toFixed(decimals);
  if (/^-0(\.0*)?$/.test(fixed)) fixed = fixed.slice(1);
  const dot = fixed.indexOf('.');
  const intPart = dot === -1 ? fixed : fixed.slice(0, dot);
  const fracPart = dot === -1 ? '' : fixed.slice(dot);
  const sign = intPart.startsWith('-') ? '-' : '';
  const digits = sign ? intPart.slice(1) : intPart;
  return sign + (grouping ? groupThousands(digits) : digits) + fracPart;
}

function decimalsFor(column, decimals) {
  return column.kind === 'metric' && INTEGER_METRICS.includes(column.op) ? 0 : decimals;
}

/** The text shown for one cell; null becomes `empty`. */
function cellText(value, column, { decimals, grouping, empty }) {
  if (value === null || value === undefined) return empty;
  if (typeof value === 'number') return formatNumber(value, decimalsFor(column, decimals), { grouping });
  return String(value);
}

function isRightAligned(column) {
  return column.kind === 'metric';
}

/**
 * Aligned plain-text table: header, a dashed rule, then one line per row.
 * Metric columns are right-aligned, key columns left-aligned; columns are separated by two
 * spaces and trailing whitespace is trimmed from every line.
 */
export function renderTable(report, { decimals = 2 } = {}) {
  const { columns, rows } = report;
  const cells = rows.map(row => row.map((v, i) => cellText(v, columns[i], { decimals, grouping: true, empty: '-' })));
  const widths = columns.map((col, i) => Math.max(col.name.length, ...cells.map(r => r[i].length)));

  const line = parts =>
    parts
      .map((text, i) => (isRightAligned(columns[i]) ? text.padStart(widths[i]) : text.padEnd(widths[i])))
      .join('  ')
      .trimEnd();

  const out = [line(columns.map(c => c.name)), widths.map(w => '-'.repeat(w)).join('  ')];
  for (const r of cells) out.push(line(r));
  if (rows.length === 0) out.push('(no rows)');
  return out.join('\n') + '\n';
}

/** Quote a CSV field when it contains the delimiter, a quote or a line break. */
export function escapeCsvField(text, delimiter = ',') {
  if (text.includes(delimiter) || text.includes('"') || text.includes('\n') || text.includes('\r')) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/** CSV output: plain numbers (no thousands separators), null as an empty field, CRLF-free. */
export function renderCsv(report, { decimals = 2, delimiter = ',' } = {}) {
  const { columns, rows } = report;
  const lines = [columns.map(c => escapeCsvField(c.name, delimiter)).join(delimiter)];
  for (const row of rows) {
    const fields = row.map((v, i) => cellText(v, columns[i], { decimals, grouping: false, empty: '' }));
    lines.push(fields.map(f => escapeCsvField(f, delimiter)).join(delimiter));
  }
  return lines.join('\n') + '\n';
}

function roundTo(value, decimals) {
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/** JSON output: an array of objects keyed by column name; numbers rounded, null kept. */
export function renderJson(report, { decimals = 2 } = {}) {
  const { columns, rows } = report;
  const objects = rows.map(row => {
    const obj = {};
    columns.forEach((col, i) => {
      const v = row[i];
      obj[col.name] = typeof v === 'number' ? roundTo(v, decimalsFor(col, decimals)) : v;
    });
    return obj;
  });
  return JSON.stringify(objects, null, 2) + '\n';
}

const RENDERERS = { table: renderTable, csv: renderCsv, json: renderJson };

export function render(report, output = 'table', opts = {}) {
  const renderer = RENDERERS[output];
  if (!renderer) throw new Error(`Unknown output format "${output}"`);
  return renderer(report, opts);
}
