// Request parsing.

import { HttpError } from './errors.js';

export const KNOWN_METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];

function decodeQueryPart(text) {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    return text;
  }
}

export function parseQuery(search) {
  const out = {};
  for (const pair of search.replace(/^\?/, '').split('&')) {
    if (pair === '') continue;
    const eq = pair.indexOf('=');
    const key = decodeQueryPart(eq === -1 ? pair : pair.slice(0, eq));
    const value = decodeQueryPart(eq === -1 ? '' : pair.slice(eq + 1));
    if (Object.hasOwn(out, key)) out[key] = [].concat(out[key], value);
    else out[key] = value;
  }
  return out;
}

/** Normalise a raw request description. Throws HttpError(400) on bad input. */
export function parseRequest(raw) {
  if (raw === null || typeof raw !== 'object') throw new HttpError(400, 'Request must be an object');
  const method = String(raw.method ?? 'GET').toUpperCase();
  if (!KNOWN_METHODS.includes(method)) throw new HttpError(501, `Method ${method} not implemented`);
  const url = String(raw.url ?? '/');
  const [beforeHash] = url.split('#');
  const q = beforeHash.indexOf('?');
  const path = q === -1 ? beforeHash : beforeHash.slice(0, q);
  if (!path.startsWith('/')) throw new HttpError(400, `Invalid request path "${path}"`);
  const headers = {};
  for (const [k, v] of Object.entries(raw.headers ?? {})) headers[k.toLowerCase()] = String(v);
  return {
    method,
    url,
    path,
    query: parseQuery(q === -1 ? '' : beforeHash.slice(q)),
    headers,
    body: raw.body,
  };
}
