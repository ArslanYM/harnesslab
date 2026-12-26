import { requestKey, ttlFromCacheControl } from './keys.js';

// A caching gateway in front of an `upstream(request)` function returning
// { status, headers, body } (possibly as a promise). Only GET 200 responses
// are cached. Responses can be tagged through the "x-cache-tags" header
// (space separated) and purged by tag later.
export function createGateway({ upstream, cache, vary = [] }) {
  if (typeof upstream !== 'function') throw new TypeError('upstream must be a function');

  async function handle(request) {
    const method = (request.method ?? 'GET').toUpperCase();
    if (method !== 'GET') {
      const response = await upstream(request);
      return withCacheHeader(response, 'BYPASS');
    }
    const key = requestKey(request, { vary });
    const cached = cache.get(key);
    if (cached !== undefined) return withCacheHeader(cached, 'HIT');

    const response = await upstream(request);
    if (response.status === 200) {
      const ttl = ttlFromCacheControl(response.headers?.['cache-control']);
      if (ttl !== null) {
        const tags = (response.headers?.['x-cache-tags'] ?? '').split(/\s+/).filter(Boolean);
        const stored = { status: response.status, headers: { ...response.headers }, body: response.body };
        cache.set(key, stored, ttl === undefined ? { tags } : { ttl, tags });
      }
    }
    return withCacheHeader(response, 'MISS');
  }

  function withCacheHeader(response, state) {
    return { ...response, headers: { ...response.headers, 'x-cache': state } };
  }

  return {
    handle,
    purge: (tag) => cache.invalidate(tag),
    stats: () => cache.getStats(),
  };
}
