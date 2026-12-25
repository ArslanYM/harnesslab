import { toText, padLeft, padRight } from './strings.js';

// Escapes characters that have meaning in inline markdown text.
export function escapeInline(text) {
  return toText(text).replace(/([\\`*_[\]#])/g, '\\$1');
}

export function renderHeading(text, level = 1) {
  return `${'#'.repeat(level)} ${escapeInline(text)}`;
}

export function renderList(items, { ordered = false } = {}) {
  return items
    .map((item, i) => `${ordered ? `${i + 1}.` : '-'} ${escapeInline(item)}`)
    .join('\n');
}

const ALIGNS = new Set([undefined, 'left', 'right', 'center']);

function cellText(value) {
  return toText(value).replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
}

function padCell(text, width, align) {
  if (align === 'right') return padLeft(text, width);
  if (align === 'center') {
    const total = Math.max(0, width - text.length);
    const left = Math.floor(total / 2);
    return ' '.repeat(left) + text + ' '.repeat(total - left);
  }
  return padRight(text, width);
}

function separator(width, align) {
  if (align === 'left') return ':' + '-'.repeat(width - 1);
  if (align === 'right') return '-'.repeat(width - 1) + ':';
  if (align === 'center') return ':' + '-'.repeat(width - 2) + ':';
  return '-'.repeat(width);
}

export function renderTable(rows, columns, options = {}) {
  const { compact = false } = options;
  if (!columns || columns.length === 0) {
    throw new Error('renderTable: at least one column is required');
  }
  for (const col of columns) {
    if (!ALIGNS.has(col.align)) throw new Error(`renderTable: invalid align "${col.align}"`);
  }
  const header = columns.map(c => cellText(c.header ?? c.key));
  const body = rows.map(row => columns.map(c => cellText(row[c.key])));
  const widths = columns.map((_, i) =>
    compact ? 3 : Math.max(3, header[i].length, ...body.map(r => r[i].length)),
  );
  const line = cells => `| ${cells.join(' | ')} |`;
  const fmt = cells =>
    line(cells.map((t, i) => (compact ? t : padCell(t, widths[i], columns[i].align))));
  return [
    fmt(header),
    line(columns.map((c, i) => separator(widths[i], c.align))),
    ...body.map(fmt),
  ].join('\n');
}
