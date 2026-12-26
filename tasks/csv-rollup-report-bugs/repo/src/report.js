// Turn records into a report: { columns: [{ name, kind, op? }], rows: [[...values]] }.
import { aggregate, groupRecords, metricLabel } from './aggregate.js';

export class ReportError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ReportError';
  }
}

/**
 * Compare two cell values for sorting. Numbers compare numerically, everything else as
 * strings. null always sorts last, whatever the direction.
 */
export function compareValues(a, b, desc = false) {
  const aNull = a === null || a === undefined;
  const bNull = b === null || b === undefined;
  if (aNull || bNull) return aNull === bNull ? 0 : aNull ? 1 : -1;
  let result;
  if (typeof a === 'number' && typeof b === 'number') {
    result = a - b;
  } else {
    const sa = String(a);
    const sb = String(b);
    result = sa < sb ? -1 : sa > sb ? 1 : 0;
  }
  return desc ? -result : result;
}

function checkFields(headers, opts) {
  const known = new Set(headers);
  const wanted = [...opts.groupBy, ...opts.metrics.filter(m => m.field).map(m => m.field)];
  for (const name of wanted) {
    if (!known.has(name)) {
      const hint = headers.length ? ` (available: ${headers.join(', ')})` : '';
      throw new ReportError(`Unknown field "${name}"${hint}`);
    }
  }
}

function resolveSortIndex(columns, sort) {
  const idx = columns.findIndex(c => c.name === sort.column);
  if (idx === -1) {
    throw new ReportError(`Unknown sort column "${sort.column}" (columns: ${columns.map(c => c.name).join(', ')})`);
  }
  return idx;
}

/**
 * Build a report.
 * @param {{ headers: string[], records: object[] }} data
 * @param {{ groupBy?: string[], metrics?: {op,field}[], sort?: {column,desc}|null, limit?: number|null }} opts
 */
export function buildReport(data, opts = {}) {
  const options = {
    groupBy: opts.groupBy ?? [],
    metrics: opts.metrics?.length ? opts.metrics : [{ op: 'count', field: null }],
    sort: opts.sort ?? null,
    limit: opts.limit ?? null,
  };
  if (data.records.length > 0) checkFields(data.headers, options);

  const columns = [
    ...options.groupBy.map(name => ({ name, kind: 'key' })),
    ...options.metrics.map(m => ({ name: metricLabel(m), kind: 'metric', op: m.op })),
  ];
  const labels = new Set();
  for (const col of columns) {
    if (labels.has(col.name)) throw new ReportError(`Column "${col.name}" appears twice`);
    labels.add(col.name);
  }

  const groups = groupRecords(data.records, options.groupBy);
  let rows = groups.map(g => [...g.key, ...options.metrics.map(m => aggregate(m, g.records))]);

  const keyCount = options.groupBy.length;
  if (options.sort) {
    const idx = resolveSortIndex(columns, options.sort);
    rows = rows
      .map((row, pos) => ({ row, pos }))
      .sort((x, y) => compareValues(x.row[idx], y.row[idx], options.sort.desc) || x.pos - y.pos)
      .map(x => x.row);
  } else if (keyCount > 0) {
    rows = [...rows].sort((x, y) => {
      for (let k = 0; k < keyCount; k++) {
        const c = compareValues(x[k], y[k]);
        if (c !== 0) return c;
      }
      return 0;
    });
  }

  if (options.limit !== null) rows = rows.slice(0, options.limit);
  return { columns, rows };
}
