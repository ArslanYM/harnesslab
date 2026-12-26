// Data renderers: CSV and JSON.
import { OutputError } from './errors.js';
import { formatRows } from './columns.js';

/** Quote a CSV value when it contains the delimiter, a quote, CR or LF. */
export function escapeCsv(value, delimiter = ',') {
  const text = value === null || value === undefined ? '' : String(value);
  if (text.includes(delimiter) || /["\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** CSV with a header of column labels. Values are raw (unformatted), except with formatted: true. */
export function renderCsv(rows, columns, { delimiter = ',', formatted = false } = {}) {
  if (delimiter.length !== 1 || delimiter === '"') {
    throw new OutputError('CSV delimiter must be one character and not a quote', 'EOPTION');
  }
  const cells = formatted
    ? formatRows(rows, columns)
    : rows.map(row => columns.map(col => row[col.key]));
  const lines = [columns.map(c => escapeCsv(c.label, delimiter)).join(delimiter)];
  for (const r of cells) lines.push(r.map(v => escapeCsv(v, delimiter)).join(delimiter));
  return lines.join('\n') + '\n';
}

/** JSON array of objects keyed by column key with raw values (missing -> null). */
export function renderJson(rows, columns, { indent = 2 } = {}) {
  const data = rows.map(row => Object.fromEntries(columns.map(c => [c.key, row[c.key] ?? null])));
  return JSON.stringify(data, null, indent) + '\n';
}
