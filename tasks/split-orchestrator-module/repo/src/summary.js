// Human-readable summary of an orchestrator report.

import { attemptCounts } from './events.js';

const ORDER = ['succeeded', 'failed', 'skipped'];

/**
 *   succeeded  fetch   (1 attempt)
 *   failed     unpack  (3 attempts): disk full
 *   skipped    build
 *   ---
 *   2 succeeded, 1 failed, 1 skipped in 340ms
 */
export function formatSummary(report) {
  const attempts = attemptCounts(report.events);
  const names = Object.keys(report.status).sort((a, b) => {
    const d = ORDER.indexOf(report.status[a]) - ORDER.indexOf(report.status[b]);
    return d || a.localeCompare(b);
  });
  const width = Math.max(0, ...names.map((n) => n.length));
  const lines = names.map((name) => {
    const st = report.status[name];
    let line = `${st.padEnd(9)}  ${name.padEnd(width)}`;
    if (st !== 'skipped') {
      const n = attempts[name] ?? 0;
      line += `  (${n} attempt${n === 1 ? '' : 's'})`;
    }
    if (st === 'failed') line += `: ${report.errors[name].cause?.message ?? report.errors[name].message}`;
    return line.trimEnd();
  });
  const counts = Object.fromEntries(ORDER.map((s) => [s, names.filter((n) => report.status[n] === s).length]));
  lines.push('---');
  lines.push(`${counts.succeeded} succeeded, ${counts.failed} failed, ${counts.skipped} skipped in ${report.duration}ms`);
  return lines.join('\n');
}
