// Turn raw run records into the results table: markdown (README), JSON (website), and a terminal view.
import type { ReportData, ReportRow, RunRecord, StopReason } from '../types.ts';
import { DEFAULT_CONFIGS, MODELS } from '../../harnesslab.config.ts';
import { clusterBootstrap, pairedDelta, passHatK, wilson } from './stats.ts';
import type { Theme } from '../ui/theme.ts';
import { ciBar, fmtDuration, fmtTokens } from '../ui/render.ts';

const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

function orderBy(items: string[], known: string[]): string[] {
  const idx = (x: string) => { const i = known.indexOf(x); return i === -1 ? known.length : i; };
  return [...items].sort((a, b) => idx(a) - idx(b));
}

/** `modelOrder`: row order (the bench's own --models order, else the built-in aliases). */
export function buildReport(all: RunRecord[], k: number, modelOrder: string[] = MODELS.map(m => m.label)): ReportData {
  // Error runs (API outage, crash) say nothing about the model: they count in stopReasons, not in pass rates.
  const records = all.filter(r => r.stopReason !== 'error');
  const models = orderBy([...new Set(all.map(r => r.model))], modelOrder);
  const configs = orderBy([...new Set(all.map(r => r.config))], DEFAULT_CONFIGS.map(c => c.name));
  const taskIds = [...new Set(records.map(r => r.taskId))].sort();

  const outcomes = (model: string, config: string, tasks: string[]) =>
    tasks.map(t => records
      .filter(r => r.model === model && r.config === config && r.taskId === t)
      .sort((a, b) => a.trial - b.trial)
      .map(r => (r.passed ? 1 : 0)));

  const rows: ReportRow[] = [];
  for (const model of models) for (const config of configs) {
    const rs = records.filter(r => r.model === model && r.config === config);
    const errors = all.filter(r => r.model === model && r.config === config && r.stopReason === 'error').length;
    if (!rs.length) continue; // errors only: nothing measured, so no row (counted in errorRuns)
    const tasksHere = taskIds.filter(t => rs.some(r => r.taskId === t));
    const byTask = outcomes(model, config, tasksHere);
    const passes = rs.filter(r => r.passed).length;
    const toolEdits = rs.reduce((s, r) => s + r.editsViaTool, 0);
    const bashEdits = rs.reduce((s, r) => s + r.editsViaBash, 0);
    const shared = config === 'full' ? [] : tasksHere.filter(t => records.some(r => r.model === model && r.config === 'full' && r.taskId === t));
    const stopReasons: Record<StopReason, number> = { finish: 0, no_tool_call: 0, max_steps: 0, error: 0 };
    for (const r of rs) stopReasons[r.stopReason]++;
    stopReasons.error += errors;
    rows.push({
      model, config, n: rs.length, tasks: tasksHere.length,
      pass1: clusterBootstrap(byTask),
      pass1Wilson: wilson(passes, rs.length),
      passHatK: passHatK(byTask, k),
      deltaVsFull: shared.length ? pairedDelta(outcomes(model, config, shared), outcomes(model, 'full', shared)) : null,
      usdPerTask: mean(rs.map(r => r.costUsd)),
      meanSteps: mean(rs.map(r => r.steps)),
      meanTokens: mean(rs.map(r => r.usage.promptTokens + r.usage.completionTokens)),
      p50WallMs: median(rs.map(r => r.wallMs)),
      bashEditRate: toolEdits + bashEdits ? bashEdits / (toolEdits + bashEdits) : 0,
      contaminated: rs.filter(r => r.contaminated).length,
      stopReasons,
    });
  }

  const perTask: Record<string, Record<string, number>> = {};
  const perTaskCounts: Record<string, Record<string, { passed: number; n: number }>> = {};
  for (const t of taskIds) {
    const cells: Record<string, number> = {};
    const counts: Record<string, { passed: number; n: number }> = {};
    for (const model of models) for (const config of configs) {
      const rs = records.filter(r => r.taskId === t && r.model === model && r.config === config);
      if (!rs.length) continue;
      const passed = rs.filter(r => r.passed).length;
      cells[`${model}/${config}`] = passed / rs.length;
      counts[`${model}/${config}`] = { passed, n: rs.length };
    }
    perTask[t] = cells;
    perTaskCounts[t] = counts;
  }
  const errorRuns = all.length - records.length;
  return { generatedAt: new Date().toISOString(), k, rows, perTask, perTaskCounts, errorRuns };
}

/** Highest pass@1 for a model among its most complete configs (a half-run config can't win); ties go to the cheaper one. */
export function bestConfig(d: ReportData, model: string): ReportRow | undefined {
  const rows = d.rows.filter(r => r.model === model);
  const full = Math.max(0, ...rows.map(r => r.n));
  return rows.filter(r => r.n === full && r.n > 0).sort((a, b) => b.pass1.mean - a.pass1.mean || a.usdPerTask - b.usdPerTask)[0];
}

const pc = (x: number) => `${Math.round(x * 100)}%`;
const ci = (iv: { lo: number; hi: number }) => `[${Math.round(iv.lo * 100)}–${Math.round(iv.hi * 100)}]`;
const signed = (x: number) => { const v = Math.round(x * 100); return v === 0 ? '0' : `${v > 0 ? '+' : '−'}${Math.abs(v)}`; };

export function renderMarkdown(d: ReportData): string {
  const lines = [
    `| model | config | pass@1 (95% CI, task bootstrap) | Wilson (naive) | pass^${d.k} | Δ vs full (pp) | $/task | steps | tokens | p50 time | bash-edit % | contaminated |`,
    '|---|---|---|---|---|---|---|---|---|---|---|---|',
    ...d.rows.map(r => `| ${r.model} | ${r.config} | ${pc(r.pass1.mean)} ${ci(r.pass1)} | ${ci(r.pass1Wilson)} | ${pc(r.passHatK)} | ${r.deltaVsFull ? `${signed(r.deltaVsFull.mean)} [${signed(r.deltaVsFull.lo)}, ${signed(r.deltaVsFull.hi)}]` : '—'} | $${r.usdPerTask.toFixed(4)} | ${r.meanSteps.toFixed(1)} | ${fmtTokens(Math.round(r.meanTokens))} | ${fmtDuration(r.p50WallMs)} | ${pc(r.bashEditRate)} | ${r.contaminated} |`),
  ];
  const cols = d.rows.map(r => `${r.model}/${r.config}`);
  lines.push('', '### Per task (trials passed / trials scored)', '', `| task | ${cols.join(' | ')} |`, `|---|${cols.map(() => '---').join('|')}|`);
  for (const [task, cells] of Object.entries(d.perTaskCounts)) {
    lines.push(`| ${task} | ${cols.map(c => (cells[c] ? `${cells[c]!.passed}/${cells[c]!.n}` : '')).join(' | ')} |`);
  }
  lines.push('', '### Stop reasons', '', ...d.rows.map(r => `- ${r.model}/${r.config}: ${Object.entries(r.stopReasons).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join(', ')}`));
  if (d.models) {
    lines.push('', '### Models', '', '| model | provider and id | $/1M: input, cached, output | price from |', '|---|---|---|---|',
      ...Object.entries(d.models).map(([label, m]) => `| ${label} | ${m.provider ?? 'custom'} \`${m.id}\` | ${m.price.inputMiss}, ${m.price.inputHit}, ${m.price.output}${m.price.tiers ? ' (more for long prompts)' : ''} | ${m.priceSource ?? 'unrecorded'} |`));
  }
  return lines.join('\n') + '\n';
}

/** The results, drawn for the terminal: one block per model, a sky CI bar per config, the best one marked ★. */
export function renderTerminal(t: Theme, d: ReportData, barWidth = 32): string {
  const out: string[] = [];
  const models = [...new Set(d.rows.map(r => r.model))];
  for (const model of models) {
    out.push('', `  ${t.bold(model)}`);
    const best = bestConfig(d, model);
    for (const r of d.rows.filter(x => x.model === model)) {
      let delta = t.muted('     —');
      if (r.deltaVsFull) {
        const clear = r.deltaVsFull.hi < 0 || r.deltaVsFull.lo > 0;
        const paint = clear ? (r.deltaVsFull.mean < 0 ? t.fail : t.pass) : t.muted;
        delta = paint(`${signed(r.deltaVsFull.mean)}pp`.padStart(6));
      }
      const isBest = r === best;
      const name = r.config.padEnd(12);
      const star = isBest ? ` ${t.sky('★')}` : '  ';
      out.push(`  ${isBest ? t.bold(name) : name} ${ciBar(t, r.pass1, barWidth)} ${pc(r.pass1.mean).padStart(4)} ${t.muted(ci(r.pass1).padEnd(9))} ${delta}  $${r.usdPerTask.toFixed(4)}${star}`);
    }
  }
  if (d.errorRuns) out.push('', `  ${t.fail(`⚠ ${d.errorRuns} error run(s) (API outage or crash) are not counted.`)}`, `    ${t.muted('Re-run the bench to retry them.')}`);
  out.push(
    '',
    `  ${t.muted(`bar: pass@1 · whisker: 95% CI (task bootstrap) · $ per task · k=${d.k}`)}`,
    `  ${t.muted('Δ vs full is coloured only when its CI excludes 0 ·')} ${t.sky('★')} ${t.muted('best config')}`,
  );
  return out.join('\n');
}
