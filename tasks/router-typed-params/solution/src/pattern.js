// Route pattern parsing.
//
// A pattern is a "/"-separated list of segments:
//   static      users
//   param       :id          (matches exactly one non-empty segment)
//   typed param :id<int>     (also :id<int>? ; see param-types.js)
//   optional    :page?       (last segment only; the route also matches without it)
//   wildcard    *rest or *   (last segment only; matches one or more segments)
//
// parsePattern() turns a pattern into tokens; formatPattern() turns tokens
// back into the canonical pattern string (no trailing slash).

import { RouteDefinitionError } from './errors.js';
import { isParamType } from './param-types.js';

const PARAM_NAME = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const FORBIDDEN_IN_STATIC = /[:*?<>]/;

function fail(pattern, why) {
  throw new RouteDefinitionError(`Invalid route "${pattern}": ${why}`);
}

function parseParam(pattern, segment, isLast) {
  let body = segment.slice(1);
  let optional = false;
  if (body.endsWith('?')) {
    if (!isLast) fail(pattern, `optional param "${segment}" must be the last segment`);
    optional = true;
    body = body.slice(0, -1);
  }
  let paramType = null;
  const lt = body.indexOf('<');
  if (lt !== -1) {
    if (!body.endsWith('>')) fail(pattern, `malformed param type in "${segment}"`);
    paramType = body.slice(lt + 1, -1);
    body = body.slice(0, lt);
    if (!/^[A-Za-z]+$/.test(paramType)) fail(pattern, `malformed param type in "${segment}"`);
    if (!PARAM_NAME.test(body)) fail(pattern, `invalid param name "${body}"`);
    if (!isParamType(paramType)) {
      throw new RouteDefinitionError(`Unknown param type "${paramType}" in route "${pattern}"`);
    }
  }
  if (!PARAM_NAME.test(body)) fail(pattern, `invalid param name "${body}"`);
  return { type: 'param', name: body, optional, paramType };
}

function parseWildcard(pattern, segment, isLast) {
  if (!isLast) fail(pattern, 'a wildcard must be the last segment');
  const name = segment.length === 1 ? 'wildcard' : segment.slice(1);
  if (!PARAM_NAME.test(name)) fail(pattern, `invalid wildcard name "${name}"`);
  return { type: 'wildcard', name, explicitName: segment.length > 1 };
}

/** Parse a pattern string into an array of tokens. "/" yields []. */
export function parsePattern(pattern) {
  if (typeof pattern !== 'string' || !pattern.startsWith('/')) {
    throw new RouteDefinitionError(`Route pattern must be a string starting with "/": ${String(pattern)}`);
  }
  const trimmed = pattern.length > 1 && pattern.endsWith('/') ? pattern.slice(0, -1) : pattern;
  if (trimmed === '/') return [];

  const segments = trimmed.slice(1).split('/');
  const tokens = [];
  const seen = new Set();
  segments.forEach((segment, i) => {
    const isLast = i === segments.length - 1;
    if (segment === '') fail(pattern, 'empty segment');
    let token;
    if (segment.startsWith(':')) token = parseParam(pattern, segment, isLast);
    else if (segment.startsWith('*')) token = parseWildcard(pattern, segment, isLast);
    else {
      if (FORBIDDEN_IN_STATIC.test(segment)) fail(pattern, `unexpected character in "${segment}"`);
      token = { type: 'static', value: segment };
    }
    if (token.type !== 'static') {
      if (seen.has(token.name)) fail(pattern, `duplicate param "${token.name}"`);
      seen.add(token.name);
    }
    tokens.push(token);
  });
  return tokens;
}

/** Canonical string for a token list. */
export function formatPattern(tokens) {
  if (tokens.length === 0) return '/';
  return '/' + tokens.map(formatToken).join('/');
}

function formatToken(token) {
  switch (token.type) {
    case 'static':
      return token.value;
    case 'param':
      return `:${token.name}${token.paramType ? `<${token.paramType}>` : ''}${token.optional ? '?' : ''}`;
    case 'wildcard':
      return token.explicitName ? `*${token.name}` : '*';
    default:
      throw new Error(`Unknown token type ${token.type}`);
  }
}

/** Names of all params (including the wildcard) in order. */
export function paramNames(tokens) {
  return tokens.filter((t) => t.type !== 'static').map((t) => t.name);
}

/**
 * A route with an optional trailing param is stored twice in the trie: once
 * with and once without that segment. Returns the token lists to insert.
 */
export function expandOptional(tokens) {
  const last = tokens[tokens.length - 1];
  if (!last || last.type !== 'param' || !last.optional) return [tokens];
  return [tokens.slice(0, -1), tokens];
}

/**
 * Split a request path into decoded segments. A single trailing slash is
 * ignored. Returns null when a segment has malformed percent-encoding.
 */
export function splitRequestPath(path) {
  const trimmed = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
  if (trimmed === '/' || trimmed === '') return [];
  const out = [];
  for (const raw of trimmed.slice(1).split('/')) {
    try {
      out.push(decodeURIComponent(raw));
    } catch {
      return null;
    }
  }
  return out;
}
