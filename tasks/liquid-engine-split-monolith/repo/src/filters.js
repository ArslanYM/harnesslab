import { strftime, toDate } from './strftime.js';

/**
 * Standard filters. Signature: (input, ...args) => output.
 * `{{ name | append: "!" | upcase }}` calls upcase(append(name, "!")).
 */

const toStr = (v) => (v === null || v === undefined ? '' : Array.isArray(v) ? v.join('') : String(v));

function toNumber(v) {
  if (typeof v === 'number') return v;
  const n = Number(v);
  return Number.isNaN(n) ? 0 : n;
}

function toList(v) {
  if (v === null || v === undefined) return [];
  return Array.isArray(v) ? v : [v];
}

function property(item, key) {
  if (item === null || item === undefined) return undefined;
  return Object.hasOwn(Object(item), key) ? item[key] : undefined;
}

export function createStandardFilters({ clock = () => Date.now() } = {}) {
  return Object.freeze({
    upcase: (v) => toStr(v).toUpperCase(),
    downcase: (v) => toStr(v).toLowerCase(),
    capitalize: (v) => {
      const s = toStr(v);
      return s.charAt(0).toUpperCase() + s.slice(1);
    },
    strip: (v) => toStr(v).trim(),
    lstrip: (v) => toStr(v).replace(/^\s+/, ''),
    rstrip: (v) => toStr(v).replace(/\s+$/, ''),
    append: (v, s) => toStr(v) + toStr(s),
    prepend: (v, s) => toStr(s) + toStr(v),
    replace: (v, a, b) => toStr(v).split(toStr(a)).join(toStr(b)),
    replace_first: (v, a, b) => {
      const s = toStr(v);
      const i = s.indexOf(toStr(a));
      return i === -1 ? s : s.slice(0, i) + toStr(b) + s.slice(i + toStr(a).length);
    },
    remove: (v, a) => toStr(v).split(toStr(a)).join(''),
    truncate: (v, n = 50, end = '...') => {
      const s = toStr(v);
      const len = toNumber(n);
      if (s.length <= len) return s;
      return s.slice(0, Math.max(0, len - toStr(end).length)) + toStr(end);
    },
    truncatewords: (v, n = 15, end = '...') => {
      const words = toStr(v).split(/\s+/).filter(Boolean);
      const len = Math.max(1, toNumber(n));
      if (words.length <= len) return words.join(' ');
      return words.slice(0, len).join(' ') + toStr(end);
    },
    split: (v, sep) => toStr(v).split(toStr(sep)),
    join: (v, sep = ' ') => toList(v).map(toStr).join(toStr(sep)),
    size: (v) => (typeof v === 'string' || Array.isArray(v) ? v.length : v && typeof v === 'object' ? Object.keys(v).length : 0),
    first: (v) => (Array.isArray(v) || typeof v === 'string' ? v[0] : undefined),
    last: (v) => (Array.isArray(v) || typeof v === 'string' ? v[v.length - 1] : undefined),
    reverse: (v) => [...toList(v)].reverse(),
    sort: (v, key) => {
      const list = [...toList(v)];
      const pick = key === undefined ? (x) => x : (x) => property(x, toStr(key));
      return list.sort((a, b) => {
        const x = pick(a);
        const y = pick(b);
        if (x === y) return 0;
        if (x === undefined || x === null) return 1;
        if (y === undefined || y === null) return -1;
        return x < y ? -1 : 1;
      });
    },
    uniq: (v) => [...new Set(toList(v))],
    compact: (v) => toList(v).filter((x) => x !== null && x !== undefined),
    map: (v, key) => toList(v).map((x) => property(x, toStr(key))),
    where: (v, key, value) =>
      toList(v).filter((x) => (value === undefined ? Boolean(property(x, toStr(key))) : property(x, toStr(key)) === value)),
    concat: (v, other) => toList(v).concat(toList(other)),
    plus: (v, n) => toNumber(v) + toNumber(n),
    minus: (v, n) => toNumber(v) - toNumber(n),
    times: (v, n) => toNumber(v) * toNumber(n),
    divided_by: (v, n) => {
      const d = toNumber(n);
      if (d === 0) throw new RangeError('divided_by: division by zero');
      const q = toNumber(v) / d;
      return Number.isInteger(toNumber(v)) && Number.isInteger(d) ? Math.floor(q) : q;
    },
    modulo: (v, n) => toNumber(v) % toNumber(n),
    abs: (v) => Math.abs(toNumber(v)),
    round: (v, digits = 0) => {
      const f = 10 ** toNumber(digits);
      return Math.round(toNumber(v) * f) / f;
    },
    ceil: (v) => Math.ceil(toNumber(v)),
    floor: (v) => Math.floor(toNumber(v)),
    at_least: (v, n) => Math.max(toNumber(v), toNumber(n)),
    at_most: (v, n) => Math.min(toNumber(v), toNumber(n)),
    default: (v, fallback) => (v === null || v === undefined || v === false || v === '' || (Array.isArray(v) && v.length === 0) ? fallback : v),
    escape: (v) =>
      toStr(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]),
    url_encode: (v) => encodeURIComponent(toStr(v)),
    newline_to_br: (v) => toStr(v).replace(/\r?\n/g, '<br />\n'),
    date: (v, format) => {
      const d = toDate(v, clock);
      return d === null ? toStr(v) : strftime(d, toStr(format));
    },
  });
}

export const standardFilters = createStandardFilters();
