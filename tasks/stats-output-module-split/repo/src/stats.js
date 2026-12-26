// Per-group statistics over a numeric field: count, sum, mean, min, max, p50, p90, p99.

/** Nearest-rank percentile of an ascending-sorted array (p in 0..100). */
export function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  if (p <= 0) return sorted[0];
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(rank, sorted.length) - 1];
}

export const STATS = Object.freeze(['count', 'sum', 'mean', 'min', 'max', 'p50', 'p90', 'p99']);

/** Statistics for a list of numbers (non-numbers are ignored, but counted in `count`). */
export function describe(values) {
  const nums = values.filter(v => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  const sum = nums.reduce((acc, n) => acc + n, 0);
  return {
    count: values.length,
    sum: nums.length ? sum : null,
    mean: nums.length ? sum / nums.length : null,
    min: nums.length ? nums[0] : null,
    max: nums.length ? nums[nums.length - 1] : null,
    p50: percentile(nums, 50),
    p90: percentile(nums, 90),
    p99: percentile(nums, 99),
  };
}

/**
 * Group rows by `by` (or not at all) and describe `field` per group.
 * Returns rows like { [by]: key, count, sum, ... } sorted by key, plus `share` = group sum / total sum.
 */
export function groupStats(rows, { by = null, field, stats = STATS } = {}) {
  const groups = new Map();
  for (const row of rows) {
    const key = by === null ? 'all' : row[by] ?? '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row[field]);
  }
  const described = [...groups.entries()].map(([key, values]) => ({ key, ...describe(values) }));
  const total = described.reduce((acc, g) => acc + (g.sum ?? 0), 0);
  described.sort((a, b) => (String(a.key) < String(b.key) ? -1 : String(a.key) > String(b.key) ? 1 : 0));
  return described.map(g => {
    const out = { [by ?? 'group']: g.key };
    for (const s of stats) out[s] = g[s];
    out.share = total === 0 || g.sum === null ? null : g.sum / total;
    return out;
  });
}
