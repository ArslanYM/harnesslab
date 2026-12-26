// Builds the immutable-ish request object handed to middleware and handlers.

import { badRequest } from './errors.js';
import { parseQuery } from './query.js';

export const METHODS = Object.freeze(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);

function normalizeHeaders(input) {
  const headers = Object.create(null);
  if (!input) return headers;
  let entries;
  if (input instanceof Map) entries = Array.from(input.entries());
  else if (Array.isArray(input)) entries = input;
  else entries = Object.entries(input);
  for (const [rawName, rawValue] of entries) {
    if (rawValue === undefined || rawValue === null) continue;
    const name = String(rawName).toLowerCase();
    const value = Array.isArray(rawValue) ? rawValue.map(String).join(', ') : String(rawValue);
    headers[name] = name in headers ? `${headers[name]}, ${value}` : value;
  }
  return headers;
}

/** Split "/a/b?x=1#frag" into { pathname: "/a/b", search: "?x=1" }. */
export function splitUrl(url) {
  let rest = url;
  const hash = rest.indexOf('#');
  if (hash !== -1) rest = rest.slice(0, hash);
  const q = rest.indexOf('?');
  const pathname = q === -1 ? rest : rest.slice(0, q);
  const search = q === -1 ? '' : rest.slice(q);
  return { pathname, search };
}

function parseMediaType(value) {
  if (!value) return '';
  return value.split(';')[0].trim().toLowerCase();
}

/**
 * Create a request from a plain description:
 *   { method = 'GET', url, headers = {}, body }
 * Throws a 400 HttpError for malformed input.
 */
export function createRequest(input) {
  if (!input || typeof input !== 'object') throw new TypeError('createRequest expects an object');
  const method = String(input.method ?? 'GET').toUpperCase();
  if (!METHODS.includes(method)) throw badRequest(`Unsupported method ${method}`);
  if (typeof input.url !== 'string' || input.url === '') throw badRequest('Request URL is required');

  const { pathname, search } = splitUrl(input.url);
  if (!pathname.startsWith('/')) throw badRequest(`Request path must start with "/": ${input.url}`);
  if (pathname.includes('//')) throw badRequest(`Request path contains an empty segment: ${pathname}`);

  const headers = normalizeHeaders(input.headers);
  const query = parseQuery(search);

  return {
    method,
    url: input.url,
    path: pathname,
    search,
    query,
    headers,
    body: input.body,
    get(name) {
      return headers[String(name).toLowerCase()];
    },
    is(type) {
      const actual = parseMediaType(headers['content-type']);
      if (!actual) return false;
      const wanted = type.toLowerCase();
      if (wanted.endsWith('/*')) return actual.startsWith(wanted.slice(0, -1));
      if (!wanted.includes('/')) return actual.endsWith(`/${wanted}`) || actual.endsWith(`+${wanted}`);
      return actual === wanted;
    },
    accepts(...types) {
      const accept = headers.accept;
      if (!accept) return types[0] ?? false;
      const ranges = accept.split(',').map((part) => {
        const [range, ...paramsList] = part.trim().split(';');
        const qParam = paramsList.map((p) => p.trim()).find((p) => p.startsWith('q='));
        const q = qParam ? Number(qParam.slice(2)) : 1;
        return { range: range.trim().toLowerCase(), q: Number.isNaN(q) ? 0 : q };
      }).filter((r) => r.q > 0).sort((a, b) => b.q - a.q);
      for (const { range } of ranges) {
        for (const type of types) {
          const t = type.toLowerCase();
          if (range === '*/*' || range === t) return type;
          if (range.endsWith('/*') && t.startsWith(range.slice(0, -1))) return type;
        }
      }
      return false;
    },
  };
}
