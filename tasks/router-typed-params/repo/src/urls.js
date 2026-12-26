// Reverse routing: build a URL for a route from its tokens and params.

function encodeQuery(query) {
  const parts = [];
  for (const [key, value] of Object.entries(query)) {
    for (const v of Array.isArray(value) ? value : [value]) {
      if (v === undefined || v === null) continue;
      parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
    }
  }
  return parts.join('&');
}

function isBlank(value) {
  return value === undefined || value === null || value === '';
}

/**
 * Build a path from route tokens.
 * - Required params must be present (TypeError `Missing param "<name>"`).
 * - An optional param or wildcard that is missing is simply left out.
 * - Param values are percent-encoded; wildcard values keep their "/".
 * - `query` (optional object) is appended as a query string; arrays repeat the key.
 */
export function buildUrl(tokens, params = {}, query = undefined) {
  const parts = [];
  for (const token of tokens) {
    if (token.type === 'static') {
      parts.push(token.value);
      continue;
    }
    const value = params[token.name];
    if (isBlank(value)) {
      if (token.type === 'wildcard' || token.optional) continue;
      throw new TypeError(`Missing param "${token.name}"`);
    }
    if (token.type === 'wildcard') {
      parts.push(String(value).split('/').map(encodeURIComponent).join('/'));
    } else {
      parts.push(encodeURIComponent(String(value)));
    }
  }
  const path = '/' + parts.join('/');
  const qs = query ? encodeQuery(query) : '';
  return qs ? `${path}?${qs}` : path;
}
