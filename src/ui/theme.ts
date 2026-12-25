// The terminal look — same palette as the website (site/src/style.css).
// 24-bit color when the terminal supports it, a 256-color fallback otherwise, plain text when piped or NO_COLOR.

type RGB = [number, number, number];
export const PALETTE = {
  ink: [237, 233, 226] as RGB,    // --ink   main text
  dust: [161, 156, 148] as RGB,   // --dust  secondary text
  ash: [128, 123, 116] as RGB,    // --ash   quiet details, rules
  disk: [232, 162, 90] as RGB,    // --disk  accretion-disk amber: the accent
  shift: [138, 166, 242] as RGB,  // --shift Doppler blue
  pass: [58, 165, 146] as RGB,    // --s3    teal: success
  fail: [229, 107, 91] as RGB,    // warm red: failure
  s1: [106, 139, 232] as RGB,     // series colors (charts), as on the site
  s2: [217, 130, 47] as RGB,
  s3: [58, 165, 146] as RGB,
};
export type ColorName = keyof typeof PALETTE;

function to256([r, g, b]: RGB): number {
  const q = (v: number) => Math.round((v / 255) * 5);
  return 16 + 36 * q(r) + 6 * q(g) + q(b);
}

export interface Theme {
  enabled: boolean;
  paint(c: ColorName | RGB, s: string): string;
  ink(s: string): string; dust(s: string): string; ash(s: string): string; disk(s: string): string; shift(s: string): string;
  pass(s: string): string; fail(s: string): string;
  series(i: number): (s: string) => string;
  bold(s: string): string; dim(s: string): string;
  /** Color each character along a gradient from a to b. */
  gradient(s: string, a: RGB, b: RGB): string;
}

export function makeTheme(opts: { color: boolean; truecolor: boolean }): Theme {
  const fg = (rgb: RGB) => (opts.truecolor ? `\x1b[38;2;${rgb[0]};${rgb[1]};${rgb[2]}m` : `\x1b[38;5;${to256(rgb)}m`);
  const paint = (c: ColorName | RGB, s: string) => {
    if (!opts.color || s === '') return s;
    const rgb = typeof c === 'string' ? PALETTE[c] : c;
    return `${fg(rgb)}${s}\x1b[39m`;
  };
  const series = [PALETTE.s1, PALETTE.s2, PALETTE.s3];
  return {
    enabled: opts.color,
    paint,
    ink: s => paint('ink', s), dust: s => paint('dust', s), ash: s => paint('ash', s), disk: s => paint('disk', s), shift: s => paint('shift', s),
    pass: s => paint('pass', s), fail: s => paint('fail', s),
    series: i => s => paint(series[((i % series.length) + series.length) % series.length]!, s),
    bold: s => (opts.color ? `\x1b[1m${s}\x1b[22m` : s),
    dim: s => (opts.color ? `\x1b[2m${s}\x1b[22m` : s),
    gradient: (s, a, b) => {
      if (!opts.color) return s;
      const chars = [...s];
      return chars.map((ch, i) => {
        const t = chars.length <= 1 ? 0 : i / (chars.length - 1);
        const rgb: RGB = [0, 1, 2].map(k => Math.round(a[k]! + (b[k]! - a[k]!) * t)) as RGB;
        return ch === ' ' ? ch : paint(rgb, ch);
      }).join('');
    },
  };
}

/** The theme for this process: color only on a real terminal, never when NO_COLOR is set. */
export function detectTheme(stream: NodeJS.WriteStream = process.stdout): Theme {
  const force = process.env.FORCE_COLOR !== undefined && process.env.FORCE_COLOR !== '0';
  const color = force || (stream.isTTY === true && !process.env.NO_COLOR && process.env.TERM !== 'dumb');
  const ct = (process.env.COLORTERM ?? '').toLowerCase();
  const truecolor = ct.includes('truecolor') || ct.includes('24bit') || process.env.TERM_PROGRAM === 'iTerm.app' || process.env.TERM_PROGRAM === 'WezTerm' || process.env.TERM_PROGRAM === 'ghostty';
  return makeTheme({ color, truecolor });
}

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;]*m/g;
export const stripAnsi = (s: string) => s.replace(ANSI, '');
export const visibleWidth = (s: string) => [...stripAnsi(s)].length;
export const padEndVisible = (s: string, w: number) => s + ' '.repeat(Math.max(0, w - visibleWidth(s)));
export const padStartVisible = (s: string, w: number) => ' '.repeat(Math.max(0, w - visibleWidth(s))) + s;
