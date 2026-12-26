// The report pipeline: read → filter (--where) → list or summarize → table.
import { readTable } from './csv-reader.js';
import { compileFilter, fieldsOf } from './filter.js';
import { summarize, sortGroups, summaryTable } from './summarize.js';

export class ReportError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ReportError';
  }
}

function requireColumns(known, names, context) {
  for (const name of names) {
    if (!known.includes(name)) {
      throw new ReportError(`Unknown column "${name}" in ${context} (columns: ${known.join(', ')})`);
    }
  }
}

/**
 * Keep the rows that match every --where expression.
 * Each expression is compiled once; unknown columns are reported before any row is evaluated.
 */
export function filterRows(columns, rows, expressions = []) {
  const predicates = expressions.map(expr => {
    requireColumns(columns, fieldsOf(expr), '--where');
    return compileFilter(expr);
  });
  if (predicates.length === 0) return rows;
  return rows.filter(row => predicates.every(match => match(row)));
}

/**
 * Build the table to print.
 * opts: { where: string[], list: string[]|null, by: string|null, sum: string[], sort: {by, desc}|null,
 *         top: number|null, delimiter: string }
 */
export function buildLedgerReport(text, opts = {}) {
  const { columns, rows } = readTable(text, { delimiter: opts.delimiter ?? ',' });
  const where = opts.where ?? [];
  const filtered = filterRows(columns, rows, where);

  if (opts.list) {
    const picked = opts.list.length ? opts.list : columns;
    requireColumns(columns, picked, '--list');
    let out = filtered.map(r => picked.map(c => r[c]));
    if (opts.top !== null && opts.top !== undefined) out = out.slice(0, opts.top);
    return { columns: picked, rows: out };
  }

  const by = opts.by ?? null;
  const sum = opts.sum ?? [];
  requireColumns(columns, [...(by ? [by] : []), ...sum], by ? '--by/--sum' : '--sum');
  let groups = summarize(filtered, { by, sum });
  if (opts.sort) {
    const allowed = ['key', 'count', ...sum];
    if (!allowed.includes(opts.sort.by)) {
      throw new ReportError(`Cannot sort by "${opts.sort.by}" (expected one of ${allowed.join(', ')})`);
    }
    groups = sortGroups(groups, opts.sort);
  } else if (by) {
    groups = sortGroups(groups, { by: 'key' });
  }
  if (opts.top !== null && opts.top !== undefined) groups = groups.slice(0, opts.top);
  return summaryTable(groups, { by, sum });
}
