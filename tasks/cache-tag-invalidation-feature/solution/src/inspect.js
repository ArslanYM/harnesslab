// Text views of a store for debugging and admin pages.

export function formatStats(stats) {
  return [
    `entries: ${stats.size}/${stats.maxEntries}`,
    `hits: ${stats.hits}`,
    `misses: ${stats.misses}`,
    `hit ratio: ${(stats.hitRatio * 100).toFixed(1)}%`,
    `writes: ${stats.writes}`,
    `deletes: ${stats.deletes}`,
    `evictions: ${stats.evictions}`,
    `invalidations: ${stats.invalidations}`,
    `expired: ${stats.expired}`,
  ].join('\n');
}

function preview(value, max = 40) {
  let text;
  try {
    text = JSON.stringify(value);
  } catch {
    text = String(value);
  }
  if (text === undefined) text = String(value);
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function ttlText(expiresAt, now) {
  if (expiresAt === null) return 'no expiry';
  return `expires in ${expiresAt - now}ms`;
}

// One line per live entry, most recently used first:
//   user:1 = {"name":"Ada"} (expires in 500ms)
export function describe(store, { limit = 50 } = {}) {
  const now = store.now();
  const entries = store.entries().reverse();
  const lines = entries
    .slice(0, limit)
    .map((e) => {
      const line = `${e.key} = ${preview(e.value)} (${ttlText(e.expiresAt, now)})`;
      return e.tags.length > 0 ? `${line} [tags: ${e.tags.join(', ')}]` : line;
    });
  if (entries.length > limit) lines.push(`(${entries.length - limit} more)`);
  return lines.join('\n');
}

export function report(store) {
  return `${formatStats(store.stats())}\n---\n${describe(store)}`;
}
