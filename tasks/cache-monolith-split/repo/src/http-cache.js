import { Cache, CacheError } from './cache.js';

// Parse a Cache-Control header into a plain object, e.g.
// "public, max-age=60, no-transform" -> { public: true, 'max-age': 60, 'no-transform': true }
export function parseCacheControl(header) {
  const out = {};
  if (!header) return out;
  for (const part of String(header).split(',')) {
    const trimmed = part.trim().toLowerCase();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) {
      out[trimmed] = true;
      continue;
    }
    const name = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim().replace(/^"|"$/g, '');
    const asNumber = Number(value);
    out[name] = value !== '' && Number.isInteger(asNumber) ? asNumber : value;
  }
  return out;
}

// Returns the ttl in ms for a response, or null if it must not be cached.
export function ttlFor(response) {
  if (response.status !== 200 && response.status !== 203) return null;
  const cc = parseCacheControl(response.headers?.['cache-control']);
  if (cc['no-store'] || cc['no-cache'] || cc.private) return null;
  const maxAge = cc['s-maxage'] ?? cc['max-age'];
  if (!Number.isInteger(maxAge) || maxAge <= 0) return null;
  return maxAge * 1000;
}

export function tagsFor(url, response) {
  const tags = [`host:${new URL(url).host}`];
  const surrogate = response.headers?.['surrogate-key'];
  if (surrogate) {
    for (const key of String(surrogate).split(/\s+/)) {
      if (key) tags.push(`key:${key}`);
    }
  }
  return tags;
}

// A tiny response cache in front of an injected `fetch(url)` function that
// resolves to { status, headers, body }.
export function createResponseCache({ fetch, cache = new Cache({ capacity: 500 }) } = {}) {
  if (typeof fetch !== 'function') {
    throw new CacheError('createResponseCache needs a fetch function', 'EARG');
  }
  let upstreamCalls = 0;

  async function get(url) {
    const key = `GET ${url}`;
    const cached = cache.get(key);
    if (cached !== undefined) return { ...cached, cached: true };
    upstreamCalls++;
    const response = await fetch(url);
    const ttl = ttlFor(response);
    if (ttl !== null) {
      const stored = { status: response.status, headers: { ...response.headers }, body: response.body };
      cache.set(key, stored, { ttl, tags: tagsFor(url, response) });
    }
    return { ...response, cached: false };
  }

  return {
    get,
    purgeHost: (host) => cache.invalidateTag(`host:${host}`),
    purgeKey: (surrogateKey) => cache.invalidateTag(`key:${surrogateKey}`),
    upstreamCalls: () => upstreamCalls,
    cache,
  };
}
