// Terminal renderers. Pure functions: (theme, data) → string. The plain theme makes them easy to test.
import type { HarnessConfig, Interval, RunRecord } from '../types.ts';
import { PALETTE, type Theme, padEndVisible, visibleWidth } from './theme.ts';

// ── banner ──────────────────────────────────────────────────────────────────
/** A small black hole: photon ring + an accretion disk, Doppler-blue on the approaching side, amber on the receding side. */
export function banner(t: Theme, version = '0.1'): string {
  const star = (s: string) => t.ash(s);
  const ringTop = t.gradient('▄▄██████▄▄', PALETTE.disk, PALETTE.ink);
  const ringBot = t.gradient('▀▀██████▀▀', PALETTE.ink, PALETTE.disk);
  const diskL = t.gradient('━━━━━━━━━━━', [40, 44, 60], PALETTE.shift);
  const diskR = t.gradient('━━━━━━━━━━━━━', PALETTE.disk, [60, 40, 24]);
  const edgeL = t.paint('ink', '██▀');
  const edgeR = t.paint('disk', '▀██');
  return [
    `        ${star('·')}            ${star('✦')}               ${star('·')}`,
    `               ${ringTop}`,
    `   ${diskL}${edgeL}      ${edgeR}${diskR}    ${t.bold(t.ink('harnesslab'))} ${t.ash('v' + version)}`,
    `               ${ringBot}                  ${t.dust('find the harness settings that make a cheap model work')}`,
    `      ${star('˚')}                    ${star('·')}       ${star('✦')}`,
  ].join('\n');
}

/** One-line header for commands (run, bench, report). */
export function header(t: Theme, title: string): string {
  return `  ${t.gradient('━━━', [40, 44, 60], PALETTE.shift)}${t.ink('◖')} ${t.disk('◗')}${t.gradient('━━━', PALETTE.disk, [60, 40, 24])}  ${t.bold(t.ink('harnesslab'))} ${t.ash('·')} ${t.dust(title)}`;
}

// ── layout helpers ──────────────────────────────────────────────────────────
export function box(t: Theme, lines: string[]): string {
  const w = Math.max(...lines.map(visibleWidth)) + 4;
  const top = t.ash(`╭${'─'.repeat(w)}╮`);
  const bot = t.ash(`╰${'─'.repeat(w)}╯`);
  const mid = lines.map(l => `${t.ash('│')}  ${padEndVisible(l, w - 4)}  ${t.ash('│')}`);
  return [top, ...mid, bot].map(l => '  ' + l).join('\n');
}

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
  const on = (label: string) => `${t.disk('●')} ${t.ink(label)}`;
  const off = (label: string) => `${t.ash('○')} ${t.ash(label)}`;
  const flag = (v: boolean, label: string) => (v ? on(label) : off(label));
  return [
    `${t.disk('◆')} ${t.ink(cfg.edit === 'whole' ? 'whole-file' : 'search-replace')}`,
    flag(cfg.testFeedback, 'test-feedback'),
    flag(cfg.todo, 'todo'),
    flag(cfg.toolRepair, 'tool-repair'),
  ].join('   ');
}

// ── live step log ───────────────────────────────────────────────────────────
const TOOL_STYLE: Record<string, { glyph: string; label: string }> = {
  read_file: { glyph: '◇', label: 'read' },
  bash: { glyph: '›', label: 'bash' },
  edit_file: { glyph: '✎', label: 'edit' },
  write_file: { glyph: '✎', label: 'write' },
  todo_write: { glyph: '☰', label: 'plan' },
  finish: { glyph: '◆', label: 'finish' },
};

function oneLine(s: unknown, n: number): string {
  const x = String(s ?? '').replace(/\s+/g, ' ').trim();
  return x.length > n ? x.slice(0, n - 1) + '…' : x;
}

function summariseArgs(name: string, raw: unknown): string {
  let a: Record<string, unknown> | undefined;
  try { a = JSON.parse(String(raw)); } catch { return oneLine(raw, 70); }
  if (!a || typeof a !== 'object') return oneLine(raw, 70);
  const lines = (s: unknown) => String(s ?? '').split('\n').length;
  switch (name) {
    case 'read_file': return `${a.path}${a.start_line ? `:${a.start_line}-${a.end_line ?? ''}` : ''}`;
    case 'bash': return oneLine(String(a.command ?? '').split('\n')[0], 70);
    case 'edit_file': return `${a.path}  −${lines(a.old_str)} +${lines(a.new_str)} lines`;
    case 'write_file': return `${a.path}  ${lines(a.content)} lines`;
    case 'todo_write': return Array.isArray(a.items) ? `${a.items.length} steps · ${oneLine(a.items[0], 50)}` : '';
    case 'finish': return oneLine(a.summary, 70);
    default: return oneLine(raw, 70);
  }
}

function testSummary(t: Theme, output: string): string {
  const pass = /# pass (\d+)/.exec(output)?.[1];
  const fail = /# fail (\d+)/.exec(output)?.[1];
  if (pass !== undefined || fail !== undefined) {
    const f = Number(fail ?? 0);
    return `${t.pass(`pass ${pass ?? 0}`)} ${t.ash('·')} ${f > 0 ? t.fail(`fail ${f}`) : t.ash('fail 0')}`;
  }
  return t.dust(oneLine(output, 70));
}

/** One line of the live log for a trace event, or null if the event isn't worth showing. */
export function stepLine(t: Theme, e: Record<string, unknown>, step: number): string | null {
  const num = t.ash(String(step).padStart(2, '0'));
  const pad = '      ';
  switch (e.type) {
    case 'model_call':
      return e.content ? `${pad}${t.dim(t.dust(`“${oneLine(e.content, 90)}”`))}` : null;
    case 'tool_call': {
      const name = String(e.name);
      const st = TOOL_STYLE[name] ?? { glyph: '·', label: name };
      return `  ${num}  ${t.disk(st.glyph)} ${t.ink(st.label.padEnd(7))} ${t.dust(summariseArgs(name, e.args))}`;
    }
    case 'tool_result':
      return e.isError ? `${pad}${t.fail('⚠')} ${t.fail(oneLine(e.content, 90))}` : null;
    case 'feedback':
      return `${pad}${t.shift('⟲')} ${t.ink('tests  ')} ${testSummary(t, String(e.output ?? ''))}`;
    default:
      return null;
  }
}

// ── result card ─────────────────────────────────────────────────────────────
export function resultCard(t: Theme, r: Pick<RunRecord, 'passed' | 'contaminated' | 'stopReason' | 'steps' | 'usage' | 'costUsd' | 'wallMs'>): string {
  const verdict = r.passed ? t.bold(t.pass('✓ PASS')) : t.bold(t.fail(r.contaminated ? '✗ FAIL (contaminated)' : '✗ FAIL'));
  const tokens = r.usage.promptTokens + r.usage.completionTokens;
  const dot = t.ash(' · ');
  const stats = [t.dust(r.stopReason), t.ink(`${r.steps} steps`), t.ink(`${fmtTokens(tokens)} tok`), t.disk(`$${r.costUsd.toFixed(4)}`), t.dust(fmtDuration(r.wallMs))].join(dot);
  return box(t, [`${verdict}   ${stats}`]);
}

// ── charts ──────────────────────────────────────────────────────────────────
/** A bar with its confidence interval: solid to lo, shaded lo→mean, whisker mean→hi. */
export function ciBar(t: Theme, iv: Interval, width: number, color: (s: string) => string = t.ink): string {
  const cells = (x: number) => Math.max(0, Math.min(width, Math.round(x * width)));
  const lo = cells(iv.lo), mean = Math.max(lo, cells(iv.mean)), hi = Math.max(mean, cells(iv.hi));
  const cap = hi > mean ? hi - 1 : mean < width ? mean : -1;
  let out = '';
  for (let i = 0; i < width; i++) {
    if (i < lo) out += color('█');
    else if (i < mean) out += t.dim(color('▓'));
    else if (i === cap) out += t.ash('┤');
    else if (i < hi) out += t.ash('─');
    else out += ' ';
  }
  return out;
}

export interface ProgressInfo { done: number; total: number; spentUsd: number; estimateUsd: number; startedAt: number }
export function progressLine(t: Theme, p: ProgressInfo, width = 24): string {
  const frac = p.total ? p.done / p.total : 1;
  const filled = Math.round(frac * width);
  const bar = t.gradient('█'.repeat(filled), PALETTE.shift, PALETTE.disk) + t.ash('░'.repeat(width - filled));
  const elapsed = Date.now() - p.startedAt;
  const eta = p.done ? (elapsed / p.done) * (p.total - p.done) : 0;
  const dot = t.ash(' · ');
  return `  ${t.ash('▕')}${bar}${t.ash('▏')} ${t.ink(`${p.done}/${p.total}`)}${dot}${t.ink(pct(frac))}${dot}${t.disk(`$${p.spentUsd.toFixed(2)}`)} ${t.ash(`of ~$${p.estimateUsd.toFixed(2)}`)}${dot}${t.dust(p.done < p.total ? `eta ${fmtDuration(eta)}` : `done in ${fmtDuration(elapsed)}`)}`;
}
