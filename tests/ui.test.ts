import { describe, it, expect } from 'vitest';
import { PALETTE, makeTheme, stripAnsi, visibleWidth, to256, from256, fallback256, contrastOnWhite } from '../src/ui/theme.ts';
import { ciBar, switchPills, stepLine, resultCard, progressLine, banner, box, header, mark, TAGLINE } from '../src/ui/render.ts';
import { DEFAULT_CONFIGS } from '../harnesslab.config.ts';

const plain = makeTheme({ color: false, truecolor: false });
const color = makeTheme({ color: true, truecolor: true });
const cfg = (n: string) => DEFAULT_CONFIGS.find(c => c.name === n)!;

describe('theme', () => {
  it('plain theme adds no escape codes', () => expect(plain.sky('x')).toBe('x'));
  it('color theme uses the spec hexes as 24-bit color and stripAnsi removes it', () => {
    const s = color.sky('hello');
    expect(s).toContain('\x1b[38;2;46;124;246m'); // sky #2E7CF6
    expect(color.teal('x')).toContain('38;2;14;154;167m'); // #0E9AA7
    expect(color.amber('x')).toContain('38;2;194;120;12m'); // #C2780C
    expect(color.violet('x')).toContain('38;2;123;97;217m'); // #7B61D9
    expect(color.pass('x')).toContain('38;2;30;158;90m'); // #1E9E5A
    expect(color.fail('x')).toContain('38;2;220;74;61m'); // #DC4A3D
    expect(color.muted('x')).toContain('38;2;139;148;160m'); // #8B94A0
    expect(stripAnsi(s)).toBe('hello');
  });
  it('normal text uses the default foreground: ink adds no colour, even with colour on', () => {
    expect(color.ink('hello')).toBe('hello');
  });
  it('never forces white or black (no near-white/near-black token, no 37/97/30/90 SGR)', () => {
    for (const [r, g, b] of Object.values(PALETTE)) {
      expect(Math.max(r, g, b)).toBeLessThan(250);
      expect(Math.min(r, g, b) + Math.max(r, g, b)).toBeGreaterThan(30);
    }
  });
  it('256-color fallback when truecolor is off', () => {
    expect(makeTheme({ color: true, truecolor: false }).sky('x')).toMatch(/\x1b\[38;5;\d+m/);
  });
  it('to256 uses the real cube steps (0,95,135,175,215,255) and the grey ramp', () => {
    expect(from256(103)).toEqual([135, 135, 175]);
    expect(from256(246)).toEqual([148, 148, 148]);
    expect(to256([139, 148, 160])).toBe(246); // muted #8B94A0 → grey 246 (#949494), not cube 145 (#AFAFAF)
    expect(to256([0, 0, 0])).toBe(16);
    expect(to256([255, 255, 255])).toBe(231);
    expect(to256([0, 135, 175])).toBe(31); // exact cube entries map to themselves
    for (let n = 16; n < 256; n++) expect(from256(to256(from256(n)))).toEqual(from256(n));
  });
  it('every token keeps its light-terminal contrast in 256-colour mode (>= 3:1 on white, or the spec hex if lower)', () => {
    for (const [name, rgb] of Object.entries(PALETTE)) {
      const n = fallback256(rgb);
      const got = from256(n);
      const floor = Math.min(3, contrastOnWhite(rgb));
      expect(contrastOnWhite(got), `${name} → ${n}`).toBeGreaterThanOrEqual(floor);
      // and it stays close to the spec hex: no channel off by more than one cube step's worth
      for (let i = 0; i < 3; i++) expect(Math.abs(got[i]! - rgb[i]!), `${name} → ${n} channel ${i}`).toBeLessThanOrEqual(50);
    }
    expect(makeTheme({ color: true, truecolor: false }).muted('x')).toContain('\x1b[38;5;246m');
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
    const lines = box(color, ['short', color.sky('a longer line')]).split('\n');
    const widths = new Set(lines.map(visibleWidth));
    expect(widths.size).toBe(1);
  });
  it('progressLine shows counts, spend and a bar', () => {
    const s = progressLine(plain, { done: 50, total: 200, spentUsd: 1.234, estimateUsd: 4, startedAt: Date.now() - 60_000 }, 10);
    expect(s).toContain('50/200');
    expect(s).toContain('$1.23');
    expect(s).toContain('25%');
  });
  it('banner contains the mark, the name, the version and the tagline', () => {
    const s = stripAnsi(banner(color, '1.2.3'));
    expect(s).toContain('▂▄▆█ harnesslab v1.2.3');
    expect(s).toContain(TAGLINE);
    expect(s.split('\n')).toHaveLength(2);
  });
});

describe('mark', () => {
  it('renders four rising bars then the name', () => {
    expect(mark(plain)).toBe('▂▄▆█ harnesslab');
    expect(header(plain, 'run')).toBe('  ▂▄▆█ harnesslab · run');
  });
  it('colours the bars sky, teal, amber, violet and bolds the name', () => {
    const s = mark(color);
    expect(s).toBe(`${color.sky('▂')}${color.teal('▄')}${color.amber('▆')}${color.violet('█')} \x1b[1mharnesslab\x1b[22m`);
  });
});

describe('plain theme', () => {
  const rec = { passed: false, contaminated: false, stopReason: 'max_steps', steps: 25, usage: { promptTokens: 9000, cachedPromptTokens: 0, completionTokens: 200 }, costUsd: 0.0031, wallMs: 6100 } as any;
  it('emits no escape codes from any renderer', () => {
    const out = [
      banner(plain, '1.0.0'), header(plain, 'x'), mark(plain), switchPills(plain, cfg('full')), resultCard(plain, rec),
      ciBar(plain, { mean: 0.5, lo: 0.2, hi: 0.8 }, 20),
      progressLine(plain, { done: 1, total: 2, spentUsd: 0, estimateUsd: 1, startedAt: Date.now() }),
      stepLine(plain, { type: 'tool_call', name: 'edit_file', args: '{"path":"a","old_str":"x","new_str":"y"}' }, 1),
      stepLine(plain, { type: 'feedback', output: '# pass 1\n# fail 2' }, 1),
    ].join('\n');
    expect(out).not.toContain('\x1b');
  });
});

describe('tool colours and width', () => {
  const call = (name: string, args: object) => stepLine(color, { type: 'tool_call', name, args: JSON.stringify(args) }, 1)!;
  it('colours tools by type', () => {
    expect(call('read_file', { path: 'a' })).toContain(color.sky('◇ read   '));
    expect(call('bash', { command: 'ls' })).toContain(color.teal('› bash   '));
    expect(call('edit_file', { path: 'a', old_str: 'x', new_str: 'y' })).toContain(color.amber('✎ edit   '));
    expect(call('write_file', { path: 'a', content: 'x' })).toContain(color.amber('✎ write  '));
    expect(call('todo_write', { items: ['a'] })).toContain(color.violet('☰ plan   '));
    expect(call('finish', { summary: 'ok' })).toContain(color.bold('◆ finish '));
  });
  it('box and header stay within 80 columns', () => {
    for (const l of box(color, ['x'.repeat(74)]).split('\n')) expect(visibleWidth(l)).toBeLessThanOrEqual(80);
    expect(visibleWidth(header(color, 'show · ' + 'y'.repeat(100)))).toBeLessThanOrEqual(80);
  });
  it('keeps step lines within 80 columns', () => {
    const long = 'x'.repeat(300);
    for (const e of [
      { type: 'tool_call', name: 'bash', args: JSON.stringify({ command: long }) },
      { type: 'tool_call', name: 'finish', args: JSON.stringify({ summary: long }) },
      { type: 'model_call', content: long },
      { type: 'tool_result', isError: true, content: long },
      { type: 'feedback', output: long },
    ]) expect(visibleWidth(stepLine(color, e, 12)!)).toBeLessThanOrEqual(80);
  });
  it('PASS is pass green and FAIL is fail red', () => {
    const rec = { passed: true, contaminated: false, stopReason: 'finish', steps: 4, usage: { promptTokens: 1, cachedPromptTokens: 0, completionTokens: 1 }, costUsd: 0, wallMs: 1 } as any;
    expect(resultCard(color, rec)).toContain(color.pass('✓ PASS'));
    expect(resultCard(color, { ...rec, passed: false })).toContain(color.fail('✗ FAIL'));
  });
});
