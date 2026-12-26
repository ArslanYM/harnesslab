// Terminal renderers. Pure functions: (theme, data) → string. The plain theme makes them easy to test.
// Layout rules: two-space left margin, rounded boxes with muted borders, every line ≤ 80 columns.
import type { HarnessConfig, Interval, RunRecord } from '../types.ts';
import { type Theme, padEndVisible, visibleWidth } from './theme.ts';

export const MAX_WIDTH = 80;
export const TAGLINE = 'find the harness settings that make a cheap model work';

// ── mark, banner, header ────────────────────────────────────────────────────
/** The harnesslab mark: two staggered switches, one on (sky track + hollow knob) and one off (teal knob on a muted track), then the name in bold default foreground. */
export function mark(t: Theme): string {
  return `${t.sky('━○')}${t.teal('●')}${t.muted('━')} ${t.bold('harnesslab')}`;
}

/** The --help banner: mark + version, then the one-line tagline. */
export function banner(t: Theme, version: string): string {
  return [`  ${mark(t)} ${t.muted('v' + version)}`, `  ${t.muted(TAGLINE)}`].join('\n');
}

/** One-line header for commands (run, bench, report, show). */
export function header(t: Theme, title: string): string {
  return `  ${mark(t)} ${t.muted('·')} ${fitTo(title, 20)}`;
}

// ── layout helpers ──────────────────────────────────────────────────────────
/** A rounded box with muted borders, indented 2. Inner padding is 2 spaces, or 1 if that would pass 80 columns. */
export function box(t: Theme, lines: string[]): string {
  const content = Math.max(...lines.map(visibleWidth));
  const p = content + 8 > MAX_WIDTH ? 1 : 2;
  const w = content + 2 * p;
  const top = t.muted(`╭${'─'.repeat(w)}╮`);
  const bot = t.muted(`╰${'─'.repeat(w)}╯`);
  const gap = ' '.repeat(p);
  const mid = lines.map(l => `${t.muted('│')}${gap}${padEndVisible(l, content)}${gap}${t.muted('│')}`);
  return [top, ...mid, bot].map(l => '  ' + l).join('\n');
}

/** A muted label column, padded so values line up. */
export const label = (t: Theme, s: string, w = 9) => t.muted(s.padEnd(w));
/** Muted separator dot. */
export const sep = (t: Theme) => t.muted(' · ');

export function fmtTokens(n: number): string {
  return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}
export function fmtDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${(ms / 1000).toFixed(1)}s` : s < 3600 ? `${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s` : `${Math.floor(s / 3600)}h${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m`;
}
const pct = (x: number) => `${Math.round(x * 100)}%`;

// ── switches ────────────────────────────────────────────────────────────────
export function switchPills(t: Theme, cfg: HarnessConfig): string {
  const on = (l: string) => `${t.sky('●')} ${l}`;
  const off = (l: string) => t.muted(`○ ${l}`);
  const flag = (v: boolean, l: string) => (v ? on(l) : off(l));
  return [
    `${t.amber('◆')} ${cfg.edit === 'whole' ? 'whole-file' : 'search-replace'}`,
    flag(cfg.testFeedback, 'test-feedback'),
    flag(cfg.todo, 'todo'),
    flag(cfg.toolRepair, 'tool-repair'),
  ].join('  ');
}

// ── live step log ───────────────────────────────────────────────────────────
type Paint = (t: Theme, s: string) => string;
const TOOL_STYLE: Record<string, { glyph: string; label: string; paint: Paint }> = {
  read_file: { glyph: '◇', label: 'read', paint: (t, s) => t.sky(s) },
  bash: { glyph: '›', label: 'bash', paint: (t, s) => t.teal(s) },
  edit_file: { glyph: '✎', label: 'edit', paint: (t, s) => t.amber(s) },
  write_file: { glyph: '✎', label: 'write', paint: (t, s) => t.amber(s) },
  todo_write: { glyph: '☰', label: 'plan', paint: (t, s) => t.violet(s) },
  finish: { glyph: '◆', label: 'finish', paint: (t, s) => t.bold(s) },
};

function oneLine(s: unknown, n: number): string {
  const x = String(s ?? '').replace(/\s+/g, ' ').trim();
  return x.length > n ? x.slice(0, n - 1) + '…' : x;
}

/** Room for tool arguments: 80 columns minus "  03  ◇ read    ". */
const ARGS_W = MAX_WIDTH - 16;
/** Room for indented notes (model text, errors, feedback): 80 minus the 6-column indent and a glyph. */
const NOTE_W = MAX_WIDTH - 10;

function summariseArgs(name: string, raw: unknown): string {
  let a: Record<string, unknown> | undefined;
  try { a = JSON.parse(String(raw)); } catch { return oneLine(raw, ARGS_W); }
  if (!a || typeof a !== 'object') return oneLine(raw, ARGS_W);
  const lines = (s: unknown) => String(s ?? '').split('\n').length;
  const fit = (s: string) => oneLine(s, ARGS_W);
  switch (name) {
    case 'read_file': return fit(`${a.path}${a.start_line ? `:${a.start_line}-${a.end_line ?? ''}` : ''}`);
    case 'bash': return fit(String(a.command ?? '').split('\n')[0]!);
    case 'edit_file': return fit(`${a.path}  −${lines(a.old_str)} +${lines(a.new_str)} lines`);
    case 'write_file': return fit(`${a.path}  ${lines(a.content)} lines`);
    case 'todo_write': return Array.isArray(a.items) ? fit(`${a.items.length} steps · ${oneLine(a.items[0], 50)}`) : '';
    case 'finish': return fit(String(a.summary ?? ''));
    default: return fit(String(raw));
  }
}

function testSummary(t: Theme, output: string): string {
  const pass = /# pass (\d+)/.exec(output)?.[1];
  const fail = /# fail (\d+)/.exec(output)?.[1];
  if (pass !== undefined || fail !== undefined) {
    const f = Number(fail ?? 0);
    return `${t.pass(`pass ${pass ?? 0}`)}${sep(t)}${f > 0 ? t.fail(`fail ${f}`) : t.muted('fail 0')}`;
  }
  return t.muted(oneLine(output, NOTE_W - 8));
}

/** One line of the live log for a trace event, or null if the event isn't worth showing. */
export function stepLine(t: Theme, e: Record<string, unknown>, step: number): string | null {
  const num = t.muted(String(step).padStart(2, '0'));
  const pad = '      ';
  switch (e.type) {
    case 'model_call':
      return e.content ? `${pad}${t.muted(`“${oneLine(e.content, NOTE_W)}”`)}` : null;
    case 'tool_call': {
      const name = String(e.name);
      const st = TOOL_STYLE[name] ?? { glyph: '·', label: name, paint: (_t: Theme, s: string) => s };
      return `  ${num}  ${st.paint(t, `${st.glyph} ${st.label.padEnd(7)}`)} ${summariseArgs(name, e.args)}`;
    }
    case 'tool_result':
      return e.isError ? `${pad}${t.fail(`⚠ ${oneLine(e.content, NOTE_W)}`)}` : null;
    case 'feedback':
      return `${pad}${t.muted('⟲')} ${'tests'.padEnd(7)} ${testSummary(t, String(e.output ?? ''))}`;
    default:
      return null;
  }
}

// ── result card ─────────────────────────────────────────────────────────────
export function resultCard(t: Theme, r: Pick<RunRecord, 'passed' | 'contaminated' | 'stopReason' | 'steps' | 'usage' | 'costUsd' | 'wallMs'>): string {
  const verdict = r.passed ? t.bold(t.pass('✓ PASS')) : t.bold(t.fail(r.contaminated ? '✗ FAIL (contaminated)' : '✗ FAIL'));
  const tokens = r.usage.promptTokens + r.usage.completionTokens;
  const stats = [t.muted(r.stopReason), `${r.steps} steps`, `${fmtTokens(tokens)} tok`, `$${r.costUsd.toFixed(4)}`, t.muted(fmtDuration(r.wallMs))].join(sep(t));
  return box(t, [`${verdict}   ${stats}`]);
}

// ── charts ──────────────────────────────────────────────────────────────────
/** A bar with its confidence interval: solid to lo, shaded lo→mean, whisker mean→hi. */
export function ciBar(t: Theme, iv: Interval, width: number, color: (s: string) => string = t.sky): string {
  const cells = (x: number) => Math.max(0, Math.min(width, Math.round(x * width)));
  const lo = cells(iv.lo), mean = Math.max(lo, cells(iv.mean)), hi = Math.max(mean, cells(iv.hi));
  const cap = hi > mean ? hi - 1 : mean < width ? mean : -1;
  let solid = '', shade = '', whisker = '', rest = '';
  for (let i = 0; i < width; i++) {
    if (i < lo) solid += '█';
    else if (i < mean) shade += '▓';
    else if (i === cap) whisker += '┤';
    else if (i < hi) whisker += '─';
    else rest += ' ';
  }
  return color(solid + shade) + t.muted(whisker) + rest;
}

export interface ProgressInfo { done: number; total: number; spentUsd: number; estimateUsd: number; startedAt: number }
export function progressLine(t: Theme, p: ProgressInfo, width = 24): string {
  const frac = p.total ? p.done / p.total : 1;
  const filled = Math.round(frac * width);
  const bar = t.sky('█'.repeat(filled)) + t.muted('░'.repeat(width - filled));
  const elapsed = Date.now() - p.startedAt;
  const eta = p.done ? (elapsed / p.done) * (p.total - p.done) : 0;
  const dot = sep(t);
  return `  ${bar} ${p.done}/${p.total}${dot}${pct(frac)}${dot}$${p.spentUsd.toFixed(2)} ${t.muted(`of ~$${p.estimateUsd.toFixed(2)}`)}${dot}${t.muted(p.done < p.total ? `eta ${fmtDuration(eta)}` : `done in ${fmtDuration(elapsed)}`)}`;
}

/** Cut a plain string so a line that already uses `used` columns stays within 80. */
export function fitTo(s: string, used: number): string {
  const room = Math.max(1, MAX_WIDTH - used);
  return s.length > room ? s.slice(0, room - 1) + '…' : s;
}
