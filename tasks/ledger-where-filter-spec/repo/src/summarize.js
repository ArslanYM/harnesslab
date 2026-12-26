// Grouping and totals for ledger rows.

/** Parse an amount cell like "1,234.50", "(12.00)" (accounting negative) or "-3". Blank → null. */
export function parseAmount(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (value === null || value === undefined) return null;
  let text = String(value).trim();
  if (text === '') return null;
  let negative = false;
  if (text.startsWith('(') && text.endsWith(')')) {
    negative = true;
    text = text.slice(1, -1).trim();
  }
  text = text.replace(/,/g, '');
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(text)) return null;
  const n = Number(text);
  return negative ? -n : n;
}

/**
 * Group rows by one column and total the given amount columns.
 * Returns [{ key, count, totals: { [col]: number } }] in first-seen key order.
 * With `by === null` all rows form one group whose key is "(all)".
 */
export function summarize(rows, { by = null, sum = [] } = {}) {
  const groups = new Map();
  for (const row of rows) {
    const key = by === null ? '(all)' : String(row[by] ?? '').trim() || '(blank)';
    let g = groups.get(key);
    if (!g) {
      g = { key, count: 0, totals: Object.fromEntries(sum.map(c => [c, 0])) };
      groups.set(key, g);
    }
    g.count++;
    for (const col of sum) {
      const amount = parseAmount(row[col]);
      if (amount !== null) g.totals[col] += amount;
    }
  }
  if (by === null && groups.size === 0) {
    groups.set('(all)', { key: '(all)', count: 0, totals: Object.fromEntries(sum.map(c => [c, 0])) });
  }
  return [...groups.values()];
}

/** Sort summary groups by "key", "count" or a summed column; ties keep first-seen order. */
export function sortGroups(groups, { by = 'key', desc = false } = {}) {
  const value = g => (by === 'key' ? g.key : by === 'count' ? g.count : g.totals[by]);
  const sorted = groups
    .map((g, i) => ({ g, i }))
    .sort((a, b) => {
      const va = value(a.g);
      const vb = value(b.g);
      let c;
      if (typeof va === 'number' && typeof vb === 'number') c = va - vb;
      else c = String(va).localeCompare(String(vb), 'en');
      if (desc) c = -c;
      return c || a.i - b.i;
    });
  return sorted.map(x => x.g);
}

/** Turn summary groups into a table: { columns, rows } with rows as arrays. */
export function summaryTable(groups, { by = null, sum = [] } = {}) {
  const columns = [by ?? 'group', 'count', ...sum.map(c => `total ${c}`)];
  const rows = groups.map(g => [g.key, g.count, ...sum.map(c => Math.round(g.totals[c] * 100) / 100)]);
  return { columns, rows };
}
