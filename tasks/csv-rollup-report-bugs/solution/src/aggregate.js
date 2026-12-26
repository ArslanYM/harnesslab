// Grouping and aggregate metrics.
//
// Numeric metrics (sum, avg, min, max) only look at values that parse as numbers;
// blank and non-numeric cells are skipped. A numeric metric over a group with no
// numeric values at all has no value (null).

/** Turn a cell into a finite number, or null when it is blank / not numeric. */
export function toNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (text === '') return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

function isBlank(value) {
  return value === null || value === undefined || (typeof value === 'string' && value.trim() === '');
}

const ACCUMULATORS = {
  count: {
    init: () => 0,
    step: (acc, value, hasField) => (hasField && isBlank(value) ? acc : acc + 1),
    done: acc => acc,
  },
  sum: {
    init: () => ({ total: 0, n: 0 }),
    step: (acc, value) => {
      const x = toNumber(value);
      if (x !== null) {
        acc.total += x;
        acc.n++;
      }
      return acc;
    },
    done: acc => (acc.n === 0 ? null : acc.total),
  },
  avg: {
    init: () => ({ total: 0, n: 0 }),
    step: (acc, value) => {
      const x = toNumber(value);
      if (x !== null) {
        acc.total += x;
        acc.n++;
      }
      return acc;
    },
    done: acc => (acc.n === 0 ? null : acc.total / acc.n),
  },
  min: {
    init: () => null,
    step: (acc, value) => {
      const x = toNumber(value);
      return x === null ? acc : acc === null || x < acc ? x : acc;
    },
    done: acc => acc,
  },
  max: {
    init: () => null,
    step: (acc, value) => {
      const x = toNumber(value);
      return x === null ? acc : acc === null || x > acc ? x : acc;
    },
    done: acc => acc,
  },
  distinct: {
    init: () => new Set(),
    step: (acc, value) => {
      if (!isBlank(value)) acc.add(String(value).trim());
      return acc;
    },
    done: acc => acc.size,
  },
};

export const INTEGER_METRICS = Object.freeze(['count', 'distinct']);

/** Column label for a metric: "count" or "sum(amount)". */
export function metricLabel({ op, field }) {
  return field ? `${op}(${field})` : op;
}

/** Compute one metric over a list of records. */
export function aggregate(metric, records) {
  const impl = ACCUMULATORS[metric.op];
  if (!impl) throw new Error(`Unknown metric "${metric.op}"`);
  const hasField = metric.field !== null && metric.field !== undefined;
  let acc = impl.init();
  for (const rec of records) {
    const value = hasField ? rec[metric.field] : null;
    acc = impl.step(acc, value, hasField);
  }
  return impl.done(acc);
}

function keyPart(value) {
  if (value === null || value === undefined) return '';
  return typeof value === 'string' ? value : String(value);
}

/**
 * Group records by the given key columns, preserving first-seen order.
 * Returns [{ key: [values...], records: [...] }]. With no key columns everything is one group.
 */
export function groupRecords(records, keys) {
  if (keys.length === 0) return [{ key: [], records: [...records] }];
  const groups = new Map();
  for (const rec of records) {
    const key = keys.map(k => keyPart(rec[k]));
    const id = JSON.stringify(key);
    let group = groups.get(id);
    if (!group) {
      group = { key, records: [] };
      groups.set(id, group);
    }
    group.records.push(rec);
  }
  return [...groups.values()];
}
