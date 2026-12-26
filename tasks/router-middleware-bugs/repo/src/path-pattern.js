// Compiles route patterns such as "/users/:id", "/posts/:page?" and
// "/files/*path" into matchers, and ranks them by specificity.

import { HttpError } from './errors.js';

const PARAM_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

export class PatternError extends Error {
  constructor(pattern, message) {
    super(`Invalid route pattern "${pattern}": ${message}`);
    this.name = 'PatternError';
    this.pattern = pattern;
  }
}

/** Segment kinds, ordered from most to least specific. */
export const SEGMENT_RANK = Object.freeze({ static: 3, param: 2, optional: 1, wildcard: 0 });

function parseSegment(pattern, raw, isLast) {
  if (raw.startsWith(':')) {
    const optional = raw.endsWith('?');
    const name = optional ? raw.slice(1, -1) : raw.slice(1);
    if (!PARAM_NAME.test(name)) throw new PatternError(pattern, `bad parameter name "${name}"`);
    if (optional && !isLast) throw new PatternError(pattern, 'optional parameters must be the last segment');
    return { kind: optional ? 'optional' : 'param', name };
  }
  if (raw.startsWith('*')) {
    if (!isLast) throw new PatternError(pattern, 'a wildcard must be the last segment');
    const name = raw.length > 1 ? raw.slice(1) : '*';
    if (name !== '*' && !PARAM_NAME.test(name)) throw new PatternError(pattern, `bad wildcard name "${name}"`);
    return { kind: 'wildcard', name };
  }
  if (raw.includes(':') || raw.includes('*')) {
    throw new PatternError(pattern, `unexpected special character in segment "${raw}"`);
  }
  return { kind: 'static', value: raw };
}

/** Split a path into segments, ignoring a single trailing slash. "/" has zero segments. */
export function splitPath(pathname) {
  let p = pathname;
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  if (p === '/' || p === '') return [];
  return p.slice(1).split('/');
}

function decodeParam(name, raw) {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new HttpError(400, `Malformed URL parameter "${name}"`);
  }
}

/**
 * Compile a pattern. Returns an object with:
 *   - pattern:  the original string
 *   - segments: parsed segment descriptors
 *   - keys:     parameter names in order
 *   - match(pathname): params object, or null when the path does not match
 */
export function compilePattern(pattern) {
  if (typeof pattern !== 'string' || !pattern.startsWith('/')) {
    throw new PatternError(String(pattern), 'patterns must be strings starting with "/"');
  }
  const rawSegments = splitPath(pattern);
  const segments = rawSegments.map((raw, i) => {
    if (raw === '') throw new PatternError(pattern, 'empty segment');
    return parseSegment(pattern, raw, i === rawSegments.length - 1);
  });
  const keys = [];
  for (const seg of segments) {
    if (seg.kind === 'static') continue;
    if (keys.includes(seg.name)) throw new PatternError(pattern, `duplicate parameter "${seg.name}"`);
    keys.push(seg.name);
  }

  function match(pathname) {
    const parts = splitPath(pathname);
    const params = {};
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      const part = parts[i];
      if (seg.kind === 'wildcard') {
        params[seg.name] = parts.slice(i).map((p) => decodeParam(seg.name, p)).join('/');
        return params;
      }
      if (part === undefined) {
        if (seg.kind === 'optional') return params;
        return null;
      }
      if (seg.kind === 'static') {
        if (part !== seg.value) return null;
      } else {
        if (part === '') return null;
        params[seg.name] = decodeParam(seg.name, part);
      }
    }
    return parts.length === segments.length ? params : null;
  }

  return { pattern, segments, keys, match };
}

/**
 * Compare two compiled patterns: negative when `a` is more specific than `b`.
 * Segments are compared left to right by rank; on a common prefix the longer
 * pattern wins.
 */
export function compareSpecificity(a, b) {
  const n = Math.min(a.segments.length, b.segments.length);
  for (let i = 0; i < n; i++) {
    const diff = SEGMENT_RANK[b.segments[i].kind] - SEGMENT_RANK[a.segments[i].kind];
    if (diff !== 0) return diff;
  }
  return b.segments.length - a.segments.length;
}

/** Build a concrete path from a compiled pattern and params (reverse routing). */
export function buildPath(compiled, params = {}) {
  const out = [];
  for (const seg of compiled.segments) {
    if (seg.kind === 'static') {
      out.push(seg.value);
      continue;
    }
    const value = params[seg.name];
    if (value === undefined || value === null || value === '') {
      if (seg.kind === 'optional' || seg.kind === 'wildcard') break;
      throw new TypeError(`Missing value for parameter "${seg.name}" in "${compiled.pattern}"`);
    }
    if (seg.kind === 'wildcard') {
      out.push(String(value).split('/').map(encodeURIComponent).join('/'));
    } else {
      out.push(encodeURIComponent(String(value)));
    }
  }
  return '/' + out.join('/');
}
