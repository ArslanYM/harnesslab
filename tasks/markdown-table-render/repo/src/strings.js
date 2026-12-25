// Small string helpers shared by the markdown renderers.

export function padRight(s, width, ch = ' ') {
  return s.length >= width ? s : s + ch.repeat(width - s.length);
}

export function padLeft(s, width, ch = ' ') {
  return s.length >= width ? s : ch.repeat(width - s.length) + s;
}

export function toText(value) {
  if (value === null || value === undefined) return '';
  return String(value);
}
