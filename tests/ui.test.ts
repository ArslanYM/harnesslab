import { describe, it, expect } from 'vitest';
import { makeTheme, stripAnsi, visibleWidth } from '../src/ui/theme.ts';
import { ciBar, switchPills, stepLine, resultCard, progressLine, banner, box } from '../src/ui/render.ts';
import { DEFAULT_CONFIGS } from '../harnesslab.config.ts';

const plain = makeTheme({ color: false, truecolor: false });
const color = makeTheme({ color: true, truecolor: true });
const cfg = (n: string) => DEFAULT_CONFIGS.find(c => c.name === n)!;

describe('theme', () => {
  it('plain theme adds no escape codes', () => expect(plain.disk('x')).toBe('x'));
  it('color theme uses 24-bit color and stripAnsi removes it', () => {
    const s = color.disk('hello');
    expect(s).toContain('\x1b[38;2;232;162;90m');
    expect(stripAnsi(s)).toBe('hello');
  });
  it('256-color fallback when truecolor is off', () => {
    expect(makeTheme({ color: true, truecolor: false }).disk('x')).toMatch(/\x1b\[38;5;\d+m/);
  });
  it('visibleWidth ignores escape codes and counts wide glyphs as 1', () => {
    expect(visibleWidth(color.ink('abc'))).toBe(3);
  });
});

describe('ciBar', () => {
  it('fills to the mean, shades lo→mean, draws a whisker to hi', () => {
    // width 20: lo=0.25 → 5 cells, mean=0.5 → 10 cells, hi=0.75 → 15 cells
    const s = ciBar(plain, { mean: 0.5, lo: 0.25, hi: 0.75 }, 20);
    expect(s).toBe('█████▓▓▓▓▓────┤     ');
    expect(visibleWidth(s)).toBe(20);
  });
  it('handles 0 and 1', () => {
    expect(ciBar(plain, { mean: 0, lo: 0, hi: 0 }, 10)).toBe('┤         ');
    expect(ciBar(plain, { mean: 1, lo: 1, hi: 1 }, 10)).toBe('██████████');
  });
});

describe('switchPills', () => {
  it('shows every switch with on/off markers', () => {
    const s = switchPills(plain, cfg('baseline'));
    expect(s).toContain('whole-file');
    expect(s).toContain('○ test-feedback');
    expect(s).toContain('○ todo');
    expect(s).toContain('○ tool-repair');
    const f = switchPills(plain, cfg('full'));
    expect(f).toContain('search-replace');
    expect(f).toContain('● test-feedback');
  });
});

describe('stepLine', () => {
  it('formats a tool call with its glyph, label and short args', () => {
    const s = stepLine(plain, { type: 'tool_call', name: 'read_file', args: '{"path":"src/dates.js"}' }, 3)!;
    expect(s).toContain('03');
    expect(s).toContain('read');
    expect(s).toContain('src/dates.js');
  });
  it('shows bash commands, not raw JSON', () => {
    const s = stepLine(plain, { type: 'tool_call', name: 'bash', args: '{"command":"node --test"}' }, 1)!;
    expect(s).toContain('node --test');
    expect(s).not.toContain('{"command"');
  });
  it('flags tool errors and test feedback', () => {
    expect(stepLine(plain, { type: 'tool_result', isError: true, content: 'edit failed: not found' }, 2)).toContain('edit failed');
    expect(stepLine(plain, { type: 'feedback', output: 'exit code: 1\nnot ok 1' }, 2)).toContain('tests');
    expect(stepLine(plain, { type: 'tool_result', isError: false, content: 'ok' }, 2)).toBeNull();
  });
});

describe('cards and lines', () => {
  const rec = { passed: true, contaminated: false, stopReason: 'finish', steps: 4, usage: { promptTokens: 9000, cachedPromptTokens: 0, completionTokens: 200 }, costUsd: 0.0031, wallMs: 6100 } as any;
  it('resultCard shows PASS and the key numbers inside a box', () => {
    const s = resultCard(plain, rec);
    expect(s).toContain('PASS');
    expect(s).toContain('4 steps');
    expect(s).toContain('9.2k tok');
    expect(s).toContain('$0.0031');
    expect(s.split('\n')[0]).toMatch(/^  ╭─+╮$/);
  });
  it('resultCard shows FAIL (contaminated) when contaminated', () => {
    expect(resultCard(plain, { ...rec, passed: false, contaminated: true })).toContain('contaminated');
  });
  it('box lines all have the same visible width', () => {
    const lines = box(color, ['short', color.disk('a longer line')]).split('\n');
    const widths = new Set(lines.map(visibleWidth));
    expect(widths.size).toBe(1);
  });
  it('progressLine shows counts, spend and a bar', () => {
    const s = progressLine(plain, { done: 50, total: 200, spentUsd: 1.234, estimateUsd: 4, startedAt: Date.now() - 60_000 }, 10);
    expect(s).toContain('50/200');
    expect(s).toContain('$1.23');
    expect(s).toContain('25%');
  });
  it('banner contains the name and the tagline', () => {
    const s = stripAnsi(banner(color, '1.2.3'));
    expect(s).toContain('harnesslab');
    expect(s).toContain('1.2.3');
    expect(s).toContain('cheap model');
  });
});
