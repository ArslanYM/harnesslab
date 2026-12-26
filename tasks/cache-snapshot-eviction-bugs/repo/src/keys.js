// Cache keys for HTTP requests: method + path + sorted query string, plus the
// values of any headers listed in `vary`.

function sortedQuery(searchParams) {
  const pairs = [...searchParams.entries()];
  pairs.sort(([a, av], [b, bv]) => (a === b ? (av < bv ? -1 : av > bv ? 1 : 0) : a < b ? -1 : 1));
  return pairs.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
}

export function requestKey({ method = 'GET', url, headers = {} }, { vary = [] } = {}) {
  const parsed = new URL(url, 'http://gateway.local');
  const query = sortedQuery(parsed.searchParams);
  let key = `${method.toUpperCase()} ${parsed.pathname}${query ? `?${query}` : ''}`;
  const lowerHeaders = {};
  for (const [name, value] of Object.entries(headers)) lowerHeaders[name.toLowerCase()] = value;
  for (const name of [...vary].map((v) => v.toLowerCase()).sort()) {
    key += `|${name}=${lowerHeaders[name] ?? ''}`;
  }
  return key;
}

// Parses "max-age" / "s-maxage" / "no-store" out of a Cache-Control header.
// Returns a ttl in ms, null for "do not cache", or undefined for "no opinion".
export function ttlFromCacheControl(header) {
  if (!header) return undefined;
  const directives = new Map();
  for (const part of header.split(',')) {
    const [name, value] = part.trim().toLowerCase().split('=');
    if (name) directives.set(name, value);
  }
  if (directives.has('no-store') || directives.has('private')) return null;
  const raw = directives.get('s-maxage') ?? directives.get('max-age');
  if (raw === undefined) return undefined;
  const seconds = Number.parseInt(raw, 10);
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return seconds * 1000;
}
