// Output for `qstat`: cell formatting, column handling and the text/markdown/html/csv/json renderers.
//
// render(rows, options) is the only entry point the rest of the app uses. `rows` is an array of
// plain objects; `options.columns` picks and describes the columns to show.

export class OutputError extends Error {
  constructor(message, code = 'EOUTPUT') {
    super(message);
    this.name = 'OutputError';
    this.code = code;
  }
}

// ── cell values ──────────────────────────────────────────────────────────────

const customFormats = new Map();
const BUILTIN_FORMATS = ['text', 'number', 'integer', 'percent', 'bytes', 'duration'];
const NUMERIC_FORMATS = new Set(['number', 'integer', 'percent', 'bytes', 'duration']);
const BYTE_UNITS = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];

function groupDigits(digits) {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 1234.5 -> "1,234.50". Negative zero prints as "0". */
function formatNumber(value, { decimals = 2, thousands = true } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  let fixed = value.toFixed(decimals);
  if (/^-0(\.0+)?$/.test(fixed)) fixed = fixed.slice(1);
  const negative = fixed.startsWith('-');
  const body = negative ? fixed.slice(1) : fixed;
  const [int, frac] = body.split('.');
  const grouped = thousands ? groupDigits(int) : int;
  return (negative ? '-' : '') + grouped + (frac === undefined ? '' : `.${frac}`);
}

/** 0.125 -> "12.5%". */
function formatPercent(ratio, decimals = 1) {
  if (typeof ratio !== 'number' || !Number.isFinite(ratio)) return '';
  return `${formatNumber(ratio * 100, { decimals })}%`;
}

/** 1536 -> "1.5 KiB"; whole bytes below 1024 print without decimals ("512 B"). */
function formatBytes(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes)) return '';
  const sign = bytes < 0 ? '-' : '';
  let n = Math.abs(bytes);
  let unit = 0;
  while (n >= 1024 && unit < BYTE_UNITS.length - 1) {
    n /= 1024;
    unit++;
  }
  if (unit === 0) return `${sign}${Math.round(n)} B`;
  return `${sign}${n.toFixed(1)} ${BYTE_UNITS[unit]}`;
}

/** Milliseconds -> "850ms", "1.25s", "2m 05s", "1h 02m". */
function formatDuration(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '';
  if (ms < 0) return `-${formatDuration(-ms)}`;
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(2).replace(/\.?0+$/, '')}s`;
  const totalSeconds = Math.round(ms / 1000);
  if (totalSeconds < 3600) {
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${m}m ${String(s).padStart(2, '0')}s`;
  }
  const totalMinutes = Math.round(ms / 60_000);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

/** Register a named cell format: fn(value, column) -> string. Built-in names cannot be replaced. */
function registerFormat(name, fn, { numeric = false } = {}) {
  if (typeof name !== 'string' || !/^[a-z][a-z0-9-]*$/.test(name)) {
    throw new OutputError(`Invalid format name "${name}"`, 'EFORMAT');
  }
  if (BUILTIN_FORMATS.includes(name)) throw new OutputError(`Format "${name}" is built in`, 'EFORMAT');
  if (typeof fn !== 'function') throw new OutputError(`Format "${name}" needs a function`, 'EFORMAT');
  customFormats.set(name, { fn, numeric });
}

function isKnownFormat(name) {
  return BUILTIN_FORMATS.includes(name) || customFormats.has(name);
}

function isNumericFormat(name) {
  return NUMERIC_FORMATS.has(name) || customFormats.get(name)?.numeric === true;
}

/** Format one cell. null/undefined -> "". Unknown format -> OutputError (code EFORMAT). */
function formatCell(value, format = 'text', column = {}) {
  if (value === null || value === undefined) return '';
  const custom = customFormats.get(format);
  if (custom) return String(custom.fn(value, column));
  switch (format) {
    case 'text':
      return typeof value === 'number' ? formatNumber(value, { decimals: column.decimals ?? 2 }) : String(value);
    case 'number':
      return typeof value === 'number' ? formatNumber(value, { decimals: column.decimals ?? 2 }) : String(value);
    case 'integer':
      return typeof value === 'number' ? formatNumber(Math.round(value), { decimals: 0 }) : String(value);
    case 'percent':
      return typeof value === 'number' ? formatPercent(value, column.decimals ?? 1) : String(value);
    case 'bytes':
      return typeof value === 'number' ? formatBytes(value) : String(value);
    case 'duration':
      return typeof value === 'number' ? formatDuration(value) : String(value);
    default:
      throw new OutputError(`Unknown format "${format}"`, 'EFORMAT');
  }
}

// ── columns ──────────────────────────────────────────────────────────────────

const ALIGNMENTS = ['left', 'right', 'center'];

/**
 * Turn column options (strings or { key, label, format, align, maxWidth, decimals }) into full
 * column objects. Without explicit columns, the keys of the first row are used. A missing format
 * is inferred from the first non-null value in that column ("number" for numbers, else "text").
 */
function normalizeColumns(columns, rows) {
  const list = columns && columns.length ? columns : Object.keys(rows[0] ?? {});
  const seen = new Set();
  return list.map(spec => {
    const col = typeof spec === 'string' ? { key: spec } : { ...spec };
    if (typeof col.key !== 'string' || col.key === '') {
      throw new OutputError('Every column needs a non-empty key', 'ECOLUMN');
    }
    if (seen.has(col.key)) throw new OutputError(`Duplicate column "${col.key}"`, 'ECOLUMN');
    seen.add(col.key);
    col.label = col.label ?? col.key;
    if (col.format === undefined) {
      const sample = rows.find(r => r[col.key] !== null && r[col.key] !== undefined)?.[col.key];
      col.format = typeof sample === 'number' ? 'number' : 'text';
    } else if (!isKnownFormat(col.format)) {
      throw new OutputError(`Unknown format "${col.format}" for column "${col.key}"`, 'EFORMAT');
    }
    if (col.align === undefined) col.align = isNumericFormat(col.format) ? 'right' : 'left';
    if (!ALIGNMENTS.includes(col.align)) {
      throw new OutputError(`Bad alignment "${col.align}" for column "${col.key}"`, 'ECOLUMN');
    }
    if (col.maxWidth !== undefined && !(Number.isInteger(col.maxWidth) && col.maxWidth >= 2)) {
      throw new OutputError(`maxWidth for column "${col.key}" must be an integer >= 2`, 'ECOLUMN');
    }
    return col;
  });
}

/** Cut text to maxWidth characters, ending in "…" when shortened. */
function truncate(text, maxWidth) {
  if (maxWidth === undefined || text.length <= maxWidth) return text;
  return `${text.slice(0, maxWidth - 1)}…`;
}

/** Width of each column: the longest of its label and its cells, capped at maxWidth. */
function computeWidths(columns, cells) {
  return columns.map((col, i) => {
    const longest = Math.max(col.label.length, ...cells.map(row => row[i].length));
    return col.maxWidth === undefined ? longest : Math.min(longest, col.maxWidth);
  });
}

function pad(text, width, align) {
  const gap = width - text.length;
  if (gap <= 0) return text;
  if (align === 'right') return ' '.repeat(gap) + text;
  if (align === 'center') {
    const left = Math.floor(gap / 2);
    return ' '.repeat(left) + text + ' '.repeat(gap - left);
  }
  return text + ' '.repeat(gap);
}

function formatRows(rows, columns) {
  return rows.map(row => columns.map(col => truncate(formatCell(row[col.key], col.format, col), col.maxWidth)));
}

// ── renderers ────────────────────────────────────────────────────────────────

/**
 * Plain-text table. border "none": columns separated by two spaces, a dashed rule under the
 * header. border "ascii": +---+ frame with | separators. Trailing spaces are trimmed (none only).
 */
function renderText(rows, columns, { border = 'none' } = {}) {
  const cells = formatRows(rows, columns);
  const widths = computeWidths(columns, cells.map(r => r));
  const labels = columns.map((c, i) => truncate(c.label, widths[i]));
  if (border === 'ascii') {
    const rule = `+${widths.map(w => '-'.repeat(w + 2)).join('+')}+`;
    const line = parts => `| ${parts.map((p, i) => pad(p, widths[i], columns[i].align)).join(' | ')} |`;
    const out = [rule, line(labels), rule, ...cells.map(line)];
    if (cells.length) out.push(rule);
    return out.join('\n') + '\n';
  }
  if (border !== 'none') throw new OutputError(`Unknown border style "${border}"`, 'EOPTION');
  const line = parts => parts.map((p, i) => pad(p, widths[i], columns[i].align)).join('  ').trimEnd();
  return [line(labels), widths.map(w => '-'.repeat(w)).join('  '), ...cells.map(line)].join('\n') + '\n';
}

function escapeMarkdown(text) {
  return text.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
}

/** GitHub-flavoured Markdown table with alignment markers. */
function renderMarkdown(rows, columns) {
  const marker = { left: ':---', right: '---:', center: ':---:' };
  const cells = formatRows(rows, columns);
  const lines = [
    `| ${columns.map(c => escapeMarkdown(c.label)).join(' | ')} |`,
    `| ${columns.map(c => marker[c.align]).join(' | ')} |`,
    ...cells.map(r => `| ${r.map(escapeMarkdown).join(' | ')} |`),
  ];
  return lines.join('\n') + '\n';
}

/** Escape &, <, >, " and ' for HTML text and attribute values. */
function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** A <table> with a <thead> and <tbody>; non-left cells get a style="text-align:…" attribute. */
function renderHtml(rows, columns) {
  const attr = c => (c.align === 'left' ? '' : ` style="text-align:${c.align}"`);
  const cells = formatRows(rows, columns);
  const head = columns.map(c => `<th${attr(c)}>${escapeHtml(c.label)}</th>`).join('');
  const body = cells.map(r => `    <tr>${r.map((v, i) => `<td${attr(columns[i])}>${escapeHtml(v)}</td>`).join('')}</tr>`);
  return ['<table>', `  <thead><tr>${head}</tr></thead>`, '  <tbody>', ...body, '  </tbody>', '</table>'].join('\n') + '\n';
}

/** Quote a CSV value when it contains the delimiter, a quote, CR or LF. */
function escapeCsv(value, delimiter = ',') {
  const text = value === null || value === undefined ? '' : String(value);
  if (text.includes(delimiter) || /["\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** CSV with a header of column labels. Values are raw (unformatted), except with formatted: true. */
function renderCsv(rows, columns, { delimiter = ',', formatted = false } = {}) {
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
function renderJson(rows, columns, { indent = 2 } = {}) {
  const data = rows.map(row => Object.fromEntries(columns.map(c => [c.key, row[c.key] ?? null])));
  return JSON.stringify(data, null, indent) + '\n';
}

// ── entry point ──────────────────────────────────────────────────────────────

const RENDERERS = {
  text: renderText,
  markdown: renderMarkdown,
  html: renderHtml,
  csv: renderCsv,
  json: renderJson,
};

export const FORMATS = Object.freeze(Object.keys(RENDERERS));

export { registerFormat };

/**
 * Render rows. options: { format = 'text', columns, limit, ...renderer options }.
 * `limit` keeps only the first n rows. Unknown formats throw OutputError (code EOPTION).
 */
export function render(rows, options = {}) {
  const { format = 'text', columns, limit, ...rest } = options;
  const renderer = RENDERERS[format];
  if (!renderer) {
    throw new OutputError(`Unknown output format "${format}" (expected ${FORMATS.join(', ')})`, 'EOPTION');
  }
  if (!Array.isArray(rows)) throw new OutputError('rows must be an array', 'EOPTION');
  const shown = limit === undefined || limit === null ? rows : rows.slice(0, limit);
  const cols = normalizeColumns(columns, shown);
  return renderer(shown, cols, rest);
}
