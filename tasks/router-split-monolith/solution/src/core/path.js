// Path pattern compilation and matching.

import { HttpError, RouteError } from './errors.js';

const PATH_CACHE = new Map();
const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*/;

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Rank of each segment kind for specificity sorting (higher = more specific).
const RANK = { static: 4, constrained: 3, param: 2, optional: 1, wildcard: 0 };

function parseSegment(segment, pattern, isLast) {
  if (segment === '*') {
    if (!isLast) throw new RouteError(`Wildcard must be the last segment in "${pattern}"`, pattern);
    return { kind: 'wildcard', key: '*', source: '(?:/(.*))?' };
  }
  if (!segment.startsWith(':')) {
    if (/[:*()?]/.test(segment)) throw new RouteError(`Unexpected character in segment "${segment}" of "${pattern}"`, pattern);
    return { kind: 'static', source: `/${escapeRegex(segment)}` };
  }
  const nameMatch = NAME_RE.exec(segment.slice(1));
  if (!nameMatch) throw new RouteError(`Missing parameter name in "${pattern}"`, pattern);
  const key = nameMatch[0];
  let rest = segment.slice(1 + key.length);
  let inner = '[^/]+';
  let kind = 'param';
  if (rest.startsWith('(')) {
    const close = rest.lastIndexOf(')');
    if (close === -1) throw new RouteError(`Unbalanced parenthesis in "${pattern}"`, pattern);
    inner = rest.slice(1, close);
    if (inner === '') throw new RouteError(`Empty constraint for "${key}" in "${pattern}"`, pattern);
    if (inner.includes('(')) throw new RouteError(`Capturing groups are not allowed in "${pattern}"`, pattern);
    try {
      new RegExp(inner);
    } catch {
      throw new RouteError(`Invalid constraint for "${key}" in "${pattern}"`, pattern);
    }
    rest = rest.slice(close + 1);
    kind = 'constrained';
  }
  if (rest === '?') {
    if (!isLast) throw new RouteError(`Optional parameter "${key}" must be last in "${pattern}"`, pattern);
    return { kind: 'optional', key, source: `(?:/(${inner}))?` };
  }
  if (rest !== '') throw new RouteError(`Unexpected "${rest}" after parameter "${key}" in "${pattern}"`, pattern);
  return { kind, key, source: `/(${inner})` };
}

/**
 * Compile a pattern into a frozen { pattern, regex, keys, ranks } object.
 * Results are cached: compiling the same pattern twice returns the same object.
 */
export function compilePath(pattern) {
  if (typeof pattern !== 'string') throw new RouteError('Pattern must be a string', pattern);
  const cached = PATH_CACHE.get(pattern);
  if (cached) return cached;
  if (!pattern.startsWith('/')) throw new RouteError(`Pattern must start with "/": "${pattern}"`, pattern);

  const body = pattern.length > 1 && pattern.endsWith('/') ? pattern.slice(0, -1) : pattern;
  const segments = body === '/' ? [] : body.slice(1).split('/');
  const keys = [];
  const ranks = [];
  let source = '';
  segments.forEach((segment, i) => {
    if (segment === '') throw new RouteError(`Empty segment in "${pattern}"`, pattern);
    const parsed = parseSegment(segment, pattern, i === segments.length - 1);
    if (parsed.key !== undefined) {
      if (keys.includes(parsed.key)) throw new RouteError(`Duplicate parameter "${parsed.key}" in "${pattern}"`, pattern);
      keys.push(parsed.key);
    }
    ranks.push(RANK[parsed.kind]);
    source += parsed.source;
  });
  const regex = new RegExp(`^${source}/?$`);
  const compiled = Object.freeze({ pattern, regex, keys: Object.freeze(keys), ranks: Object.freeze(ranks) });
  PATH_CACHE.set(pattern, compiled);
  return compiled;
}

/**
 * Match a pathname. Returns a params object (optional params that are absent
 * are left out) or null. Malformed percent-encoding is a 400 HttpError.
 */
export function matchPath(compiled, pathname) {
  const m = compiled.regex.exec(pathname === '' ? '/' : pathname);
  if (!m) return null;
  const params = {};
  compiled.keys.forEach((key, i) => {
    const raw = m[i + 1];
    if (raw === undefined) return;
    try {
      params[key] = decodeURIComponent(raw);
    } catch {
      throw new HttpError(400, `Invalid URL encoding in "${key}"`);
    }
  });
  return params;
}

/** Sort comparator for route records ({ path: compiled, order }), most specific first. */
export function compareRoutes(a, b) {
  const n = Math.max(a.path.ranks.length, b.path.ranks.length);
  for (let i = 0; i < n; i++) {
    const ra = a.path.ranks[i] ?? -1;
    const rb = b.path.ranks[i] ?? -1;
    if (ra !== rb) return rb - ra;
  }
  return a.order - b.order;
}
