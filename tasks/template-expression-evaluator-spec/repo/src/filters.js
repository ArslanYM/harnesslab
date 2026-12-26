/**
 * Built-in filters. A filter is a function `(value, ...args) => result`;
 * `{{ name | truncate(10, "...") }}` calls truncate(name, 10, "...").
 */

/** Marks a string as already-escaped so autoescape leaves it alone. */
export class SafeString {
  constructor(value) {
    this.value = String(value);
  }

  toString() {
    return this.value;
  }
}

const HTML_ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);
}

function toText(value) {
  if (value === null || value === undefined) return '';
  if (value instanceof SafeString) return value.value;
  return String(value);
}

function requireNumber(name, value, what) {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    throw new TypeError(`${name}: ${what} must be a number`);
  }
  return value;
}

export const builtinFilters = {
  upper(value) {
    return toText(value).toUpperCase();
  },

  lower(value) {
    return toText(value).toLowerCase();
  },

  capitalize(value) {
    const text = toText(value);
    return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
  },

  trim(value) {
    return toText(value).trim();
  },

  /** `default(fallback, orEmpty = false)`: fallback for null/undefined (or any falsy value when orEmpty). */
  default(value, fallback = '', orEmpty = false) {
    if (value === null || value === undefined) return fallback;
    if (orEmpty && (value === '' || value === false || value === 0)) return fallback;
    return value;
  },

  length(value) {
    if (value === null || value === undefined) return 0;
    if (typeof value === 'string' || Array.isArray(value)) return value.length;
    if (value instanceof Map || value instanceof Set) return value.size;
    if (typeof value === 'object') return Object.keys(value).length;
    return 0;
  },

  join(value, separator = '') {
    if (!Array.isArray(value)) return toText(value);
    return value.map(toText).join(separator);
  },

  first(value) {
    if (typeof value === 'string' || Array.isArray(value)) return value[0];
    return undefined;
  },

  last(value) {
    if (typeof value === 'string' || Array.isArray(value)) return value[value.length - 1];
    return undefined;
  },

  reverse(value) {
    if (typeof value === 'string') return [...value].reverse().join('');
    if (Array.isArray(value)) return [...value].reverse();
    return value;
  },

  sort(value, key) {
    if (!Array.isArray(value)) return value;
    const pick = key === undefined ? (v) => v : (v) => (v === null || v === undefined ? undefined : v[key]);
    return [...value].sort((a, b) => {
      const x = pick(a);
      const y = pick(b);
      if (x === y) return 0;
      if (x === undefined) return 1;
      if (y === undefined) return -1;
      return x < y ? -1 : 1;
    });
  },

  replace(value, search, replacement = '') {
    return toText(value).split(toText(search)).join(toText(replacement));
  },

  truncate(value, length = 80, end = '...') {
    requireNumber('truncate', length, 'length');
    const text = toText(value);
    if (text.length <= length) return text;
    const keep = Math.max(0, length - end.length);
    return text.slice(0, keep) + end;
  },

  round(value, digits = 0) {
    requireNumber('round', value, 'value');
    requireNumber('round', digits, 'digits');
    const factor = 10 ** digits;
    return Math.round(value * factor) / factor;
  },

  escape(value) {
    if (value instanceof SafeString) return value;
    return new SafeString(escapeHtml(toText(value)));
  },

  safe(value) {
    return value instanceof SafeString ? value : new SafeString(toText(value));
  },

  json(value) {
    return new SafeString(JSON.stringify(value === undefined ? null : value));
  },
};
