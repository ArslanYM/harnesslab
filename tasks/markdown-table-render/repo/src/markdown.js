import { toText } from './strings.js';

// Escapes characters that have meaning in inline markdown text.
export function escapeInline(text) {
  return toText(text).replace(/([\\`*_[\]#])/g, '\\$1');
}

export function renderHeading(text, level = 1) {
  return `${'#'.repeat(level)} ${escapeInline(text)}`;
}

export function renderList(items, { ordered = false } = {}) {
  return items
    .map((item, i) => `${ordered ? `${i + 1}.` : '-'} ${escapeInline(item)}`)
    .join('\n');
}
