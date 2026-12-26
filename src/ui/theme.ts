// The terminal look: the same colour tokens as the website (design spec, hex is the source of truth).
// Ordinary text uses the terminal's DEFAULT foreground (never forced white or black), so output reads on light
// and dark terminals alike. 24-bit colour when the terminal supports it, a 256-colour fallback otherwise,
// plain text when piped or NO_COLOR is set.

type RGB = [number, number, number];
const hex = (h: string): RGB => [0, 2, 4].map(i => parseInt(h.slice(1 + i, 3 + i), 16)) as RGB;

export const PALETTE = {
  muted: hex('#8B94A0'),  // secondary text, labels, box borders
  sky: hex('#2E7CF6'),    // accent: progress, selection, CI bars, the read tool
  teal: hex('#0E9AA7'),   // the bash tool
  amber: hex('#C2780C'),  // the edit / write tools
  violet: hex('#7B61D9'), // the plan (todo) tool
  pass: hex('#1E9E5A'),   // pass, improvements, ✓
  fail: hex('#DC4A3D'),   // fail, regressions, ✗
};
export type ColorName = keyof typeof PALETTE;

/** Nearest xterm-256 colour cube entry. */
export function to256([r, g, b]: RGB): number {
  const q = (v: number) => Math.round((v / 255) * 5);
  return 16 + 36 * q(r) + 6 * q(g) + q(b);
}

export interface Theme {
  enabled: boolean;
  paint(c: ColorName, s: string): string;
  /** Normal text: the terminal's default foreground, i.e. no colour at all. */
  ink(s: string): string;
  muted(s: string): string;
  sky(s: string): string; teal(s: string): string; amber(s: string): string; violet(s: string): string;
  pass(s: string): string; fail(s: string): string;
  bold(s: string): string;
}

export function makeTheme(opts: { color: boolean; truecolor: boolean }): Theme {
  const fg = (rgb: RGB) => (opts.truecolor ? `\x1b[38;2;${rgb[0]};${rgb[1]};${rgb[2]}m` : `\x1b[38;5;${to256(rgb)}m`);
  const paint = (c: ColorName, s: string) => (!opts.color || s === '' ? s : `${fg(PALETTE[c])}${s}\x1b[39m`);
  return {
    enabled: opts.color,
    paint,
    ink: s => s,
    muted: s => paint('muted', s),
    sky: s => paint('sky', s), teal: s => paint('teal', s), amber: s => paint('amber', s), violet: s => paint('violet', s),
    pass: s => paint('pass', s), fail: s => paint('fail', s),
    bold: s => (opts.color && s !== '' ? `\x1b[1m${s}\x1b[22m` : s),
  };
}

/**
 * The theme for this process: colour only on a real terminal, never when NO_COLOR is set (unless FORCE_COLOR is).
 * FORCE_COLOR=3 forces 24-bit colour, FORCE_COLOR=1/2 force the 256-colour fallback unless COLORTERM says truecolor.
 */
export function detectTheme(stream: NodeJS.WriteStream = process.stdout): Theme {
  const fc = process.env.FORCE_COLOR;
  const force = fc !== undefined && fc !== '0' && fc !== 'false';
  const color = force || (stream.isTTY === true && !process.env.NO_COLOR && process.env.TERM !== 'dumb');
  const ct = (process.env.COLORTERM ?? '').toLowerCase();
  const tp = process.env.TERM_PROGRAM;
  const truecolor = fc === '3' || ct.includes('truecolor') || ct.includes('24bit') || tp === 'iTerm.app' || tp === 'WezTerm' || tp === 'ghostty';
  return makeTheme({ color, truecolor });
}

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;]*m/g;
export const stripAnsi = (s: string) => s.replace(ANSI, '');
export const visibleWidth = (s: string) => [...stripAnsi(s)].length;
export const padEndVisible = (s: string, w: number) => s + ' '.repeat(Math.max(0, w - visibleWidth(s)));
export const padStartVisible = (s: string, w: number) => ' '.repeat(Math.max(0, w - visibleWidth(s))) + s;
