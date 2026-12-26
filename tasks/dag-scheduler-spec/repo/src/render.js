// Text renderings of a plan.

import { perWorker } from './stats.js';

/**
 *   level 0: build, docs
 *   level 1: test, package
 *   level 2: publish
 */
export function renderLevels(levels) {
  return levels.map((ids, i) => `level ${i}: ${ids.join(', ')}`).join('\n');
}

/**
 * One row per worker; each character is `scale` time units; a job's cells show the first letter of
 * its id, idle cells show '.'.
 *
 *   w0 |bbbbtttt
 *   w1 |dd..pp..
 */
export function renderGantt(schedule, workers, scale = 1) {
  if (!Number.isInteger(scale) || scale < 1) throw new RangeError(`invalid scale: ${scale}`);
  const width = Math.ceil(schedule.makespan / scale);
  const rows = [];
  for (let w = 0; w < workers; w++) {
    const cells = new Array(width).fill('.');
    for (const s of schedule.slots) {
      if (s.worker !== w) continue;
      for (let t = s.start; t < s.end; t += scale) cells[Math.floor(t / scale)] = s.id[0];
    }
    rows.push(`w${w} |${cells.join('')}`);
  }
  return rows.join('\n');
}

/** Multi-line human summary of a plan from plan.js. */
export function renderPlan(plan, workers) {
  const lines = [];
  lines.push(`targets: ${plan.targets.join(', ')}`);
  lines.push(`jobs: ${plan.jobs.length}`);
  lines.push(renderLevels(plan.levels));
  lines.push(`critical path: ${plan.criticalPath.path.join(' -> ') || '(none)'} (${plan.criticalPath.length})`);
  lines.push(`makespan: ${plan.schedule.makespan} on ${workers} worker${workers === 1 ? '' : 's'}`);
  lines.push(`utilization: ${(plan.utilization * 100).toFixed(1)}%`);
  const busy = perWorker(plan.schedule, workers);
  busy.forEach((b, w) => lines.push(`  w${w} busy ${b}`));
  const tight = Object.entries(plan.slack).filter(([, s]) => s === 0).map(([id]) => id);
  lines.push(`zero slack: ${tight.join(', ') || '(none)'}`);
  return lines.join('\n');
}
