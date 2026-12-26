// ANSI SGR → HTML, for the terminal captures in public/terminal/*.ans.
// Pure string in, string out (no DOM), so it is unit-tested from the repo's vitest suite.
// Supported: 24-bit (38;2;r;g;b), 256-colour (38;5;n), basic 30–37 / 90–97, bold 1, dim 2,
// resets 0 / 22 / 39. Background codes are parsed and ignored; other escape sequences are dropped.

export interface AnsiOptions {
  /**
   * Map very light foreground colours (relative luminance above `lightThreshold`) to `ink`.
   * Captures made for dark terminals use near-white for ordinary text; on the light window that
   * would vanish, so this keeps them readable.
   */
  lightToInk?: boolean;
  lightThreshold?: number;
  /** Colour used for `lightToInk`. Default: the site's ink, #16191D. */
  ink?: string;
  /**
   * Under `lightToInk`, every other colour is also checked against `background` and darkened
   * (keeping its hue) until it reaches `minContrast`. Low-saturation greys start from `mutedInk`.
   * Dim text is checked after blending at `dimOpacity`, which must match `.a-d` in style.css.
   */
  background?: string;
  minContrast?: number;
  mutedInk?: string;
  dimOpacity?: number;
}

/** Opacity of dim (SGR 2) text; keep in step with `.a-d` in style.css. */
export const DIM_OPACITY = 0.8;

/** Basic ANSI colours, drawn from the site palette so 16-colour output matches the page. */
const BASIC: string[] = [
  '#16191D', // 0 black → ink
  '#DC4A3D', // 1 red → fail
  '#1E9E5A', // 2 green → pass
  '#C2780C', // 3 yellow → amber
  '#2E7CF6', // 4 blue → sky
  '#7B61D9', // 5 magenta → violet
  '#0E9AA7', // 6 cyan → teal
  '#8B94A0', // 7 white → muted
];
const BRIGHT: string[] = ['#8B94A0', '#DC4A3D', '#1E9E5A', '#C2780C', '#2E7CF6', '#7B61D9', '#0E9AA7', '#4A5260'];

const hex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
const rgbHex = (r: number, g: number, b: number) => `#${hex(r)}${hex(g)}${hex(b)}`.toUpperCase();

/** xterm 256-colour index → hex. */
export function color256(n: number): string {
  if (n < 8) return BASIC[n]!;
  if (n < 16) return BRIGHT[n - 8]!;
  if (n < 232) {
    const i = n - 16;
    const step = (v: number) => (v === 0 ? 0 : 55 + v * 40);
    return rgbHex(step(Math.floor(i / 36)), step(Math.floor(i / 6) % 6), step(i % 6));
  }
  const g = 8 + (n - 232) * 10;
  return rgbHex(g, g, g);
}

function luminance(h: string): number {
  const v = [1, 3, 5].map((i) => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * v[0]! + 0.7152 * v[1]! + 0.0722 * v[2]!;
}

/** WCAG contrast ratio between two hex colours. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const rgbOf = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
const blend = (fg: string, bg: string, alpha: number) => {
  const f = rgbOf(fg);
  const b = rgbOf(bg);
  return rgbHex(...([0, 1, 2].map((i) => f[i]! * alpha + b[i]! * (1 - alpha)) as [number, number, number]));
};

/**
 * Darken `fg` (same hue, scaled towards black) until it shows at `min` contrast on `bg`, after
 * blending at `alpha`. Greys with little saturation are first swapped for `muted`.
 */
export function readableOn(fg: string, bg: string, min: number, alpha = 1, muted = '#6B7480'): string {
  const ok = (c: string) => contrast(blend(c, bg, alpha), bg) >= min;
  if (ok(fg)) return fg;
  const [r, g, b] = rgbOf(fg);
  const sat = (Math.max(r, g, b) - Math.min(r, g, b)) / Math.max(1, Math.max(r, g, b));
  let base = fg;
  if (sat < 0.15) {
    if (ok(muted)) return muted;
    base = muted;
  }
  const [br, bgc, bb] = rgbOf(base);
  for (let k = 0.97; k > 0; k -= 0.03) {
    const c = rgbHex(br * k, bgc * k, bb * k);
    if (ok(c)) return c;
  }
  return '#000000';
}

interface Style {
  fg: string | null;
  bold: boolean;
  dim: boolean;
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function applySgr(style: Style, params: number[]): void {
  if (params.length === 0) params = [0];
  for (let i = 0; i < params.length; i++) {
    const p = params[i]!;
    if (p === 0) {
      style.fg = null;
      style.bold = false;
      style.dim = false;
    } else if (p === 1) style.bold = true;
    else if (p === 2) style.dim = true;
    else if (p === 22) {
      style.bold = false;
      style.dim = false;
    } else if (p === 39) style.fg = null;
    else if (p >= 30 && p <= 37) style.fg = BASIC[p - 30]!;
    else if (p >= 90 && p <= 97) style.fg = BRIGHT[p - 90]!;
    else if (p === 38 || p === 48) {
      const mode = params[i + 1];
      let value: string | null = null;
      if (mode === 2) {
        value = rgbHex(params[i + 2] ?? 0, params[i + 3] ?? 0, params[i + 4] ?? 0);
        i += 4;
      } else if (mode === 5) {
        value = color256(params[i + 2] ?? 0);
        i += 2;
      }
      if (p === 38 && value) style.fg = value;
    }
    // Anything else (italic, underline, backgrounds 40–47/100–107, 49) is ignored.
  }
}

function open(style: Style, opts: AnsiOptions): string {
  const cls: string[] = [];
  if (style.bold) cls.push('a-b');
  if (style.dim) cls.push('a-d');
  let fg = style.fg;
  if (fg && opts.lightToInk) {
    if (luminance(fg) > (opts.lightThreshold ?? 0.6)) fg = opts.ink ?? '#16191D';
    else
      fg = readableOn(
        fg,
        opts.background ?? '#FBFCFD',
        opts.minContrast ?? 4.5,
        style.dim ? (opts.dimOpacity ?? DIM_OPACITY) : 1,
        opts.mutedInk ?? '#6B7480',
      );
  }
  if (!cls.length && !fg) return '';
  return `<span${cls.length ? ` class="${cls.join(' ')}"` : ''}${fg ? ` style="color:${fg}"` : ''}>`;
}

/**
 * Convert ANSI text to HTML, one string per line. Spans never cross a line break, so each line
 * can be shown or hidden on its own (the hero replay does this).
 */
export function ansiToHtmlLines(src: string, opts: AnsiOptions = {}): string[] {
  const text = src.replace(/\r\n/g, '\n').replace(/\n$/, '');
  const style: Style = { fg: null, bold: false, dim: false };
  const out: string[] = [];
  // Split on line breaks first; the style carries over from one line to the next.
  for (const rawLine of text.split('\n')) {
    // A bare \r rewrites the line: keep only what comes after the last one.
    const line = rawLine.includes('\r') ? rawLine.slice(rawLine.lastIndexOf('\r') + 1) : rawLine;
    let html = '';
    let buf = '';
    const flush = () => {
      if (!buf) return;
      const o = open(style, opts);
      html += o ? `${o}${escapeHtml(buf)}</span>` : escapeHtml(buf);
      buf = '';
    };
    // eslint-disable-next-line no-control-regex
    const re = /\x1b\[([0-9;?]*)([A-Za-z])|\x1b[^[]/g;
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(line))) {
      buf += line.slice(last, m.index);
      last = m.index + m[0].length;
      if (m[2] === 'm') {
        flush();
        const params = (m[1] ?? '')
          .split(';')
          .filter((s) => s !== '')
          .map(Number);
        applySgr(style, params);
      }
    }
    buf += line.slice(last);
    flush();
    out.push(html);
  }
  return out;
}

export const ansiToHtml = (src: string, opts: AnsiOptions = {}) => ansiToHtmlLines(src, opts).join('\n');
