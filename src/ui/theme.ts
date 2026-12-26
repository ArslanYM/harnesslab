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

// The real xterm-256 levels: the 6x6x6 cube (16-231) does NOT step evenly, and the grey ramp (232-255) is 8, 18, ... 238.
const CUBE = [0, 95, 135, 175, 215, 255];
const dist2 = (a: RGB, b: RGB) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

/** The RGB an xterm-256 colour index (16-255) actually shows. */
export function from256(n: number): RGB {
  if (n >= 232) { const v = 8 + 10 * (n - 232); return [v, v, v]; }
  const i = n - 16;
  return [CUBE[Math.floor(i / 36)]!, CUBE[Math.floor(i / 6) % 6]!, CUBE[i % 6]!];
}

/** Nearest xterm-256 colour: the closest cube step per channel, or the closest grey-ramp entry if that is nearer. */
export function to256(rgb: RGB): number {
  const step = (v: number) => CUBE.reduce((best, c, i) => (Math.abs(c - v) < Math.abs(CUBE[best]! - v) ? i : best), 0);
  const cube = 16 + 36 * step(rgb[0]) + 6 * step(rgb[1]) + step(rgb[2]);
  const avg = (rgb[0] + rgb[1] + rgb[2]) / 3;
  const grey = 232 + Math.max(0, Math.min(23, Math.round((avg - 8) / 10)));
  return dist2(from256(grey), rgb) < dist2(from256(cube), rgb) ? grey : cube;
}

/** WCAG contrast ratio of a colour against white. */
export function contrastOnWhite(rgb: RGB): number {
  const lin = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  const lum = 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
  return 1.05 / (lum + 0.05);
}

/**
 * The 256-colour stand-in for a token: the nearest xterm-256 colour, unless that one would read worse on a light
 * terminal than 3:1 on white (or than the spec hex itself, if that is lower); then the nearest one that does not.
 */
const fallbackCache = new Map<string, number>();
export function fallback256(rgb: RGB): number {
  const key = rgb.join(',');
  const hit = fallbackCache.get(key);
  if (hit !== undefined) return hit;
  const n = pickFallback(rgb);
  fallbackCache.set(key, n);
  return n;
}
function pickFallback(rgb: RGB): number {
  const nearest = to256(rgb);
  const floor = Math.min(3, contrastOnWhite(rgb));
  if (contrastOnWhite(from256(nearest)) >= floor) return nearest;
  const all = Array.from({ length: 240 }, (_, i) => i + 16).sort((a, b) => dist2(from256(a), rgb) - dist2(from256(b), rgb));
  return all.find(n => contrastOnWhite(from256(n)) >= floor) ?? nearest;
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
  const fg = (rgb: RGB) => (opts.truecolor ? `\x1b[38;2;${rgb[0]};${rgb[1]};${rgb[2]}m` : `\x1b[38;5;${fallback256(rgb)}m`);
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
