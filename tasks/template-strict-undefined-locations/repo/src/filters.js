import { toText } from './evaluator.js';

/**
 * Built-in filters: `(input, ...args) => output`.
 */
export const builtinFilters = Object.freeze({
  upper: (v) => toText(v).toUpperCase(),
  lower: (v) => toText(v).toLowerCase(),
  title: (v) => toText(v).replace(/\b([a-z])/g, (m) => m.toUpperCase()),
  trim: (v) => toText(v).trim(),
  length: (v) => {
    if (v === null || v === undefined) return 0;
    if (typeof v === 'string' || Array.isArray(v)) return v.length;
    if (typeof v === 'object') return Object.keys(v).length;
    return 0;
  },
  /** default(fallback): fallback when the value is undefined or null. */
  default: (v, fallback = '') => (v === undefined || v === null ? fallback : v),
  join: (v, sep = '') => (Array.isArray(v) ? v.map(toText).join(toText(sep)) : toText(v)),
  first: (v) => (Array.isArray(v) || typeof v === 'string' ? v[0] : undefined),
  last: (v) => (Array.isArray(v) || typeof v === 'string' ? v[v.length - 1] : undefined),
  items: (v) => (v !== null && typeof v === 'object' ? Object.entries(v) : []),
  keys: (v) => (v !== null && typeof v === 'object' ? Object.keys(v) : []),
  sort: (v, attr) => {
    if (!Array.isArray(v)) return v;
    const pick = attr === undefined ? (x) => x : (x) => (x === null || x === undefined ? undefined : x[attr]);
    return [...v].sort((a, b) => {
      const x = pick(a);
      const y = pick(b);
      if (x === y) return 0;
      return x < y ? -1 : 1;
    });
  },
  replace: (v, a, b) => toText(v).split(toText(a)).join(toText(b)),
  truncate: (v, n = 255, end = '...') => {
    const s = toText(v);
    return s.length <= n ? s : s.slice(0, Math.max(0, n - end.length)) + end;
  },
  round: (v, digits = 0) => {
    const f = 10 ** digits;
    return Math.round(Number(v) * f) / f;
  },
  escape: (v) =>
    toText(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]),
  int: (v) => {
    const n = parseInt(toText(v), 10);
    return Number.isNaN(n) ? 0 : n;
  },
});
