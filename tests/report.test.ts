// Report tests. buildReport uses wilson(), so these need AUTHOR Task 10 to pass.
import { describe, it, expect } from 'vitest';
import { buildReport, renderMarkdown, renderTerminal, bestConfig } from '../src/report/report.ts';
import { makeTheme, stripAnsi } from '../src/ui/theme.ts';
import type { RunRecord } from '../src/types.ts';

function rec(taskId: string, model: string, config: string, trial: number, passed: boolean, extra: Partial<RunRecord> = {}): RunRecord {
  return {
    benchId: 'b', runId: `${taskId}__${model}__${config}__t${trial}`, taskId, model, config, trial, passed, contaminated: false,
    stopReason: 'finish', steps: 4, usage: { promptTokens: 1000, cachedPromptTokens: 0, completionTokens: 100 }, costUsd: 0.01, wallMs: 1000,
    editsViaTool: 1, editsViaBash: 0, ...extra,
  };
}
// 2 tasks × 2 configs × k=2, one model. full: t1 2/2, t2 1/2. baseline: t1 0/2, t2 1/2.
const records: RunRecord[] = [
  rec('t1', 'm', 'full', 0, true), rec('t1', 'm', 'full', 1, true),
  rec('t2', 'm', 'full', 0, true), rec('t2', 'm', 'full', 1, false, { editsViaTool: 0, editsViaBash: 1 }),
  rec('t1', 'm', 'baseline', 0, false, { stopReason: 'max_steps' }), rec('t1', 'm', 'baseline', 1, false, { contaminated: true }),
  rec('t2', 'm', 'baseline', 0, true), rec('t2', 'm', 'baseline', 1, false),
];

describe('buildReport (needs AUTHOR Task 10)', () => {
  const report = () => buildReport(records, 2);
  it('one row per (model, config), in DEFAULT_CONFIGS order', () => {
    const d = report();
    expect(d.rows.map(r => `${r.model}/${r.config}`)).toEqual(['m/full', 'm/baseline']);
  });
  it('pass@1, pass^k and counts are right', () => {
    const d = report();
    const full = d.rows[0]!;
    expect(full.n).toBe(4);
    expect(full.tasks).toBe(2);
    expect(full.pass1.mean).toBeCloseTo(0.75, 10);
    expect(full.passHatK).toBe(0.5);
    expect(full.pass1Wilson.mean).toBeCloseTo(0.75, 10);
  });
  it('full has no delta; other configs have a paired delta vs full', () => {
    const d = report();
    expect(d.rows[0]!.deltaVsFull).toBeNull();
    expect(d.rows[1]!.deltaVsFull!.mean).toBeCloseTo(0.25 - 0.75, 10);
  });
  it('bash-edit rate, contamination, stop reasons, cost and steps', () => {
    const d = report();
    const full = d.rows[0]!, base = d.rows[1]!;
    expect(full.bashEditRate).toBeCloseTo(1 / 4, 10); // 1 bash edit out of 4 edits
    expect(base.contaminated).toBe(1);
    expect(base.stopReasons.max_steps).toBe(1);
    expect(full.usdPerTask).toBeCloseTo(0.01, 10);
    expect(full.meanSteps).toBe(4);
    expect(full.meanTokens).toBe(1100);
  });
  it('perTask pass rates', () => {
    const d = report();
    expect(d.perTask.t2!['m/full']).toBe(0.5);
    expect(d.perTask.t1!['m/baseline']).toBe(0);
  });
  it('bestConfig picks the highest pass@1 per model', () => {
    const d = report();
    expect(bestConfig(d, 'm')!.config).toBe('full');
  });
  it('markdown has a header and one row per (model, config)', () => {
    const d = report();
    const md = renderMarkdown(d);
    expect(md).toContain('| model | config | pass@1');
    expect(md.split('\n').filter(l => l.startsWith('| m |'))).toHaveLength(2);
  });
  it('terminal view shows every config with a bar and percentage', () => {
    const d = report();
    const s = stripAnsi(renderTerminal(makeTheme({ color: false, truecolor: false }), d));
    expect(s).toContain('full');
    expect(s).toContain('baseline');
    expect(s).toContain('75%');
  });
  it('terminal view marks the best config with ★, fits 80 columns, and leaves money uncoloured', () => {
    const d = report();
    const color = makeTheme({ color: true, truecolor: true });
    const s = renderTerminal(color, d);
    for (const l of s.split('\n')) expect([...stripAnsi(l)].length).toBeLessThanOrEqual(80);
    const fullLine = stripAnsi(s).split('\n').find(l => l.trim().startsWith('full'))!;
    expect(fullLine.trimEnd().endsWith('★')).toBe(true);
    expect(s).toMatch(/ \$\d\.\d{4}/); // "$0.0000" printed in the default foreground, no escape right before it
  });
});

describe('buildReport robustness (needs AUTHOR Task 10)', () => {
  it('error runs are left out of pass rates but counted in stop reasons', () => {
    const rs = [rec('t1', 'm', 'full', 0, true), rec('t1', 'm', 'full', 1, false, { stopReason: 'error' })];
    const row = buildReport(rs, 2).rows[0]!;
    expect(row.n).toBe(1);
    expect(row.pass1.mean).toBe(1);
    expect(row.stopReasons.error).toBe(1);
  });
  it('per-task markdown prints passed/n from real counts, not a rounded fraction', () => {
    const rs = [rec('t1', 'm', 'full', 0, true), rec('t1', 'm', 'full', 1, false)];
    expect(renderMarkdown(buildReport(rs, 3))).toContain('| t1 | 1/2 |');
  });
  it('bestConfig ignores configs with fewer runs than the most complete one', () => {
    const rs = [
      rec('t1', 'm', 'full', 0, true), rec('t1', 'm', 'full', 1, false), rec('t2', 'm', 'full', 0, true), rec('t2', 'm', 'full', 1, false),
      rec('t1', 'm', 'baseline', 0, true),
    ];
    expect(bestConfig(buildReport(rs, 2), 'm')!.config).toBe('full');
  });
  it('a config with only error runs gets no row (nothing was measured) and errorRuns counts them', () => {
    const rs = [rec('t1', 'm', 'full', 0, true), rec('t1', 'm', 'baseline', 0, false, { stopReason: 'error' })];
    const d = buildReport(rs, 1);
    expect(d.rows.map(r => r.config)).toEqual(['full']);
    expect(d.errorRuns).toBe(1);
    expect(stripAnsi(renderTerminal(makeTheme({ color: false, truecolor: false }), d))).toContain('1 error run(s)');
  });
});

