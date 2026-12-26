// Human-readable summaries of a Cache for logs and admin endpoints.

function pad(label, width) {
  return label + ' '.repeat(Math.max(1, width - label.length));
}

export function formatStats(stats) {
  const rows = [
    ['size', `${stats.size}/${stats.capacity}`],
    ['hits', String(stats.hits)],
    ['misses', String(stats.misses)],
    ['hit rate', `${(stats.hitRate * 100).toFixed(1)}%`],
    ['sets', String(stats.sets)],
    ['deletes', String(stats.deletes)],
    ['evictions', String(stats.evictions)],
    ['expirations', String(stats.expirations)],
    ['invalidations', String(stats.invalidations)],
  ];
  const width = Math.max(...rows.map(([label]) => label.length)) + 2;
  return rows.map(([label, value]) => pad(label, width) + value).join('\n');
}

function formatTtl(ms) {
  if (ms === Infinity) return 'never';
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60_000)}m${Math.floor((ms % 60_000) / 1000)}s`;
}

// One line per live key, most recently used first.
export function formatKeys(cache, { limit = 20 } = {}) {
  const keys = cache.keys();
  const lines = keys.slice(0, limit).map((key) => `${key}  (expires: ${formatTtl(cache.ttl(key))})`);
  if (keys.length > limit) lines.push(`... ${keys.length - limit} more`);
  return lines.join('\n');
}

export function summarize(cache) {
  return `${formatStats(cache.stats())}\ntags          ${cache.tags().join(', ') || '-'}`;
}
