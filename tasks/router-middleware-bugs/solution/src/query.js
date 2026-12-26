// Query string parsing and serialisation (application/x-www-form-urlencoded).

function decodeComponent(text) {
  const spaced = text.replace(/\+/g, ' ');
  try {
    return decodeURIComponent(spaced);
  } catch {
    // Leave malformed escapes as they are rather than failing the request.
    return spaced;
  }
}

function encodeComponent(text) {
  return encodeURIComponent(text).replace(/%20/g, '+');
}

/**
 * Parse "a=1&b=two&a=3" into { a: ['1', '3'], b: 'two' }.
 * - A leading "?" is ignored.
 * - Keys without "=" get the empty string as value.
 * - Repeated keys collect their values into an array, in order.
 * - Empty pairs ("a=1&&b=2") are skipped.
 * The result has a null prototype so keys like "__proto__" are safe.
 */
export function parseQuery(search) {
  const out = Object.create(null);
  if (typeof search !== 'string' || search === '' || search === '?') return out;
  const text = search.startsWith('?') ? search.slice(1) : search;
  for (const pair of text.split('&')) {
    if (pair === '') continue;
    const eq = pair.indexOf('=');
    const rawKey = eq === -1 ? pair : pair.slice(0, eq);
    const rawValue = eq === -1 ? '' : pair.slice(eq + 1);
    const key = decodeComponent(rawKey);
    if (key === '') continue;
    const value = decodeComponent(rawValue);
    if (key in out) {
      const prev = out[key];
      out[key] = Array.isArray(prev) ? [...prev, value] : [prev, value];
    } else {
      out[key] = value;
    }
  }
  return out;
}

/**
 * Serialise an object into a query string (without the leading "?").
 * Arrays repeat the key; null/undefined values are skipped.
 */
export function stringifyQuery(params) {
  const parts = [];
  for (const [key, value] of Object.entries(params ?? {})) {
    const values = Array.isArray(value) ? value : [value];
    for (const v of values) {
      if (v === undefined || v === null) continue;
      parts.push(`${encodeComponent(key)}=${encodeComponent(String(v))}`);
    }
  }
  return parts.join('&');
}

/** Return the first value for a key (arrays yield their first element). */
export function firstValue(query, key) {
  const value = query[key];
  return Array.isArray(value) ? value[0] : value;
}
