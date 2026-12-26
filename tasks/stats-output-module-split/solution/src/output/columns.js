// Column normalisation, truncation, widths and padding.
import { OutputError } from './errors.js';
import { formatCell, isKnownFormat, isNumericFormat } from './values.js';

const ALIGNMENTS = ['left', 'right', 'center'];

/**
 * Turn column options (strings or { key, label, format, align, maxWidth, decimals }) into full
 * column objects. Without explicit columns, the keys of the first row are used. A missing format
 * is inferred from the first non-null value in that column ("number" for numbers, else "text").
 */
export function normalizeColumns(columns, rows) {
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
export function truncate(text, maxWidth) {
  if (maxWidth === undefined || text.length <= maxWidth) return text;
  return `${text.slice(0, maxWidth - 1)}…`;
}

/** Width of each column: the longest of its label and its cells, capped at maxWidth. */
export function computeWidths(columns, cells) {
  return columns.map((col, i) => {
    const longest = Math.max(col.label.length, ...cells.map(row => row[i].length));
    return col.maxWidth === undefined ? longest : Math.min(longest, col.maxWidth);
  });
}

export function pad(text, width, align) {
  const gap = width - text.length;
  if (gap <= 0) return text;
  if (align === 'right') return ' '.repeat(gap) + text;
  if (align === 'center') {
    const left = Math.floor(gap / 2);
    return ' '.repeat(left) + text + ' '.repeat(gap - left);
  }
  return text + ' '.repeat(gap);
}

export function formatRows(rows, columns) {
  return rows.map(row => columns.map(col => truncate(formatCell(row[col.key], col.format, col), col.maxWidth)));
}
