import { describe, expect, it } from 'vitest';
import { ansiToHtml, ansiToHtmlLines, color256, contrast, DIM_OPACITY, readableOn } from '../site/src/ansi.ts';

const E = '\x1b[';

describe('site ANSI renderer', () => {
  it('passes plain text through, escaped', () => {
    expect(ansiToHtml('a < b & "c"')).toBe('a &lt; b &amp; &quot;c&quot;');
  });

  it('renders 24-bit, 256 and basic colours, and resets with 39', () => {
    expect(ansiToHtml(`${E}38;2;46;124;246mread${E}39m x`)).toBe('<span style="color:#2E7CF6">read</span> x');
    expect(ansiToHtml(`${E}38;5;196mred${E}0m`)).toBe('<span style="color:#FF0000">red</span>');
    expect(ansiToHtml(`${E}32mok${E}39m`)).toBe('<span style="color:#1E9E5A">ok</span>');
    expect(ansiToHtml(`${E}91mno${E}39m`)).toBe('<span style="color:#DC4A3D">no</span>');
  });

  it('handles bold and dim, and 22 clears both', () => {
    expect(ansiToHtml(`${E}1mB${E}22m ${E}2mD${E}22m`)).toBe('<span class="a-b">B</span> <span class="a-d">D</span>');
    expect(ansiToHtml(`${E}1m${E}38;2;1;2;3mX${E}0mY`)).toBe('<span class="a-b" style="color:#010203">X</span>Y');
  });

  it('carries style across lines without spans crossing a line break', () => {
    const lines = ansiToHtmlLines(`${E}31mone\ntwo${E}39m\nthree\n`);
    expect(lines).toEqual(['<span style="color:#DC4A3D">one</span>', '<span style="color:#DC4A3D">two</span>', 'three']);
  });

  it('drops non-SGR escapes and keeps the text after a carriage return', () => {
    expect(ansiToHtml(`old\r${E}2Knew`)).toBe('new');
  });

  it('maps very light colours to ink when asked', () => {
    const s = `${E}38;2;237;233;226mtext${E}39m`;
    expect(ansiToHtml(s)).toContain('#EDE9E2');
    expect(ansiToHtml(s, { lightToInk: true })).toBe('<span style="color:#16191D">text</span>');
    // Colours that already read well on the light window are kept.
    expect(ansiToHtml(`${E}38;2;30;100;200mx`, { lightToInk: true })).toContain('#1E64C8');
  });

  it('darkens mid-light captures colours to AA contrast on the light window', () => {
    const bg = '#FBFCFD';
    const colourOf = (html: string) => /color:(#[0-9A-F]{6})/.exec(html)![1]!;
    // Old palette secondary grey: low saturation, so it becomes the site's muted text colour.
    const grey = colourOf(ansiToHtml(`${E}38;2;161;156;148mpath`, { lightToInk: true }));
    expect(grey).toBe('#6B7480');
    expect(contrast(grey, bg)).toBeGreaterThanOrEqual(4.5);
    // Old orange keeps its hue but gets darker.
    const orange = colourOf(ansiToHtml(`${E}38;2;232;162;90m$0.04`, { lightToInk: true }));
    expect(contrast(orange, bg)).toBeGreaterThanOrEqual(4.5);
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(orange.slice(i, i + 2), 16));
    expect(r! > g! && g! > b!).toBe(true);
    // Dim grey stays readable after the .a-d opacity is applied.
    const dim = ansiToHtml(`${E}2m${E}38;2;161;156;148mthinking`, { lightToInk: true });
    expect(dim).toContain('class="a-d"');
    const dimFg = colourOf(dim);
    const blended = readableOn(dimFg, bg, 4.5, DIM_OPACITY);
    expect(blended).toBe(dimFg);
  });

  it('computes the 256-colour cube and grey ramp', () => {
    expect(color256(16)).toBe('#000000');
    expect(color256(231)).toBe('#FFFFFF');
    expect(color256(232)).toBe('#080808');
  });
});
