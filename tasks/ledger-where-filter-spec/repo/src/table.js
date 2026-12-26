// Output renderers for { columns, rows } tables where rows are arrays of cells.

function cell(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(2);
  return String(value);
}

function isNumericColumn(rows, index) {
  return rows.length > 0 && rows.every(r => typeof r[index] === 'number' || r[index] === null || r[index] === '');
}

/** Fixed-width text table with a rule under the header; numeric columns are right-aligned. */
export function renderText({ columns, rows }) {
  const text = rows.map(r => r.map(cell));
  const right = columns.map((_, i) => isNumericColumn(rows, i));
  const width = columns.map((c, i) => Math.max(c.length, ...text.map(r => r[i].length)));
  const fmt = cells => cells.map((s, i) => (right[i] ? s.padStart(width[i]) : s.padEnd(width[i]))).join(' | ').trimEnd();
  const lines = [fmt(columns), width.map(w => '-'.repeat(w)).join('-+-')];
  for (const r of text) lines.push(fmt(r));
  return lines.join('\n') + '\n';
}

function escapeMarkdown(s) {
  return s.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

/** GitHub-flavoured Markdown table; numeric columns get a right-aligned marker. */
export function renderMarkdown({ columns, rows }) {
  const right = columns.map((_, i) => isNumericColumn(rows, i));
  const lines = [
    `| ${columns.map(escapeMarkdown).join(' | ')} |`,
    `| ${columns.map((_, i) => (right[i] ? '---:' : '---')).join(' | ')} |`,
  ];
  for (const r of rows) lines.push(`| ${r.map(v => escapeMarkdown(cell(v))).join(' | ')} |`);
  return lines.join('\n') + '\n';
}

function csvField(s) {
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** RFC 4180 CSV with LF line endings. */
export function renderCsv({ columns, rows }) {
  const lines = [columns.map(csvField).join(',')];
  for (const r of rows) lines.push(r.map(v => csvField(cell(v))).join(','));
  return lines.join('\n') + '\n';
}

export const RENDERERS = Object.freeze({ text: renderText, md: renderMarkdown, csv: renderCsv });

export function renderTable(table, format = 'text') {
  const fn = RENDERERS[format];
  if (!fn) throw new Error(`Unknown format "${format}" (expected ${Object.keys(RENDERERS).join(', ')})`);
  return fn(table);
}
