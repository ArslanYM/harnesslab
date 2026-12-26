// Text rendering of a schedule result.
//
// formatReport(result) produces a table followed by summary lines, e.g.
//
//   JOB     STATUS     ATTEMPTS  START  END
//   build   succeeded  1         0      30
//   test    failed     2         30     65
//   deploy  skipped    0         -      -
//   makespan: 65
//   succeeded: 1, failed: 1, skipped: 1
//
// Columns are left-aligned, padded to the widest cell in the column (header included) and
// separated by two spaces; trailing spaces are trimmed from every line. Missing values print as "-".
//
// When any job runs in a pool, a POOL column follows JOB. Every configured pool then gets a line
// "pool <name>: limit <limit>, peak <peak>" after the summary, sorted by name.

import { summarize } from './scheduler.js';

function cell(value) {
  return value === null || value === undefined ? '-' : String(value);
}

/** Render rows (arrays of strings) as an aligned table. */
export function renderTable(rows) {
  if (rows.length === 0) return [];
  const widths = rows[0].map((_, col) => Math.max(...rows.map((row) => row[col].length)));
  return rows.map((row) =>
    row
      .map((value, col) => value.padEnd(widths[col]))
      .join('  ')
      .trimEnd(),
  );
}

/** The table columns, as [header, (job) => value] pairs. */
export function reportColumns(withPool = false) {
  return [
    ['JOB', (job) => job.name],
    ...(withPool ? [['POOL', (job) => job.pool]] : []),
    ['STATUS', (job) => job.status],
    ['ATTEMPTS', (job) => job.attempts],
    ['START', (job) => job.start],
    ['END', (job) => job.end],
  ];
}

export function formatReport(result) {
  const columns = reportColumns(result.jobs.some((job) => job.pool !== null && job.pool !== undefined));
  const rows = [columns.map(([header]) => header)];
  for (const job of result.jobs) rows.push(columns.map(([, get]) => cell(get(job))));
  const lines = renderTable(rows);
  const counts = summarize(result);
  lines.push(`makespan: ${result.makespan}`);
  lines.push(`succeeded: ${counts.succeeded}, failed: ${counts.failed}, skipped: ${counts.skipped}`);
  const pools = result.pools ?? {};
  for (const name of Object.keys(pools).sort()) {
    lines.push(`pool ${name}: limit ${pools[name].limit}, peak ${pools[name].peak}`);
  }
  return lines.join('\n') + '\n';
}

/**
 * One line per timeline event:
 *   t=0 start build #1
 *   t=30 failure test #1
 *   t=65 skip deploy
 */
export function formatTimeline(result) {
  const lines = result.timeline.map((e) => {
    const attempt = e.attempt === undefined ? '' : ` #${e.attempt}`;
    return `t=${e.time} ${e.type} ${e.job}${attempt}`;
  });
  return lines.join('\n') + (lines.length ? '\n' : '');
}

/**
 * A coarse Gantt chart: one row per job, one character per `scale` ms.
 * '#' = running, '.' = idle (waiting or done), 'x' marks the end of a failed job.
 */
export function formatGantt(result, scale = 10) {
  if (!Number.isInteger(scale) || scale < 1) throw new RangeError(`invalid scale: ${scale}`);
  const width = Math.ceil(result.makespan / scale);
  const nameWidth = Math.max(0, ...result.jobs.map((j) => j.name.length));
  const runningAt = new Map(result.jobs.map((j) => [j.name, []]));
  const open = new Map();
  for (const e of result.timeline) {
    if (e.type === 'start') open.set(e.job, e.time);
    if (e.type === 'success' || e.type === 'failure') {
      runningAt.get(e.job).push([open.get(e.job), e.time]);
      open.delete(e.job);
    }
  }
  const lines = [];
  for (const job of result.jobs) {
    let bar = '';
    for (let i = 0; i < width; i++) {
      const t = i * scale;
      const busy = runningAt.get(job.name).some(([s, end]) => t >= s && t < end);
      bar += busy ? '#' : '.';
    }
    if (job.status === 'failed') bar += 'x';
    lines.push(`${job.name.padEnd(nameWidth)} |${bar}`.trimEnd());
  }
  return lines.join('\n') + (lines.length ? '\n' : '');
}
