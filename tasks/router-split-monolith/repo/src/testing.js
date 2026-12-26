import { compilePath, matchPath } from './app.js';

/** Convenience wrapper for tests: inject(app, 'GET', '/x', { headers, body }). */
export async function inject(app, method, url, { headers, body } = {}) {
  const res = await app.handle({ method, url, headers, body });
  return {
    ...res,
    json() {
      return JSON.parse(res.body);
    },
  };
}

/** Assert-free helper: does `pattern` match `path`? Returns params or null. */
export function tryMatch(pattern, path) {
  return matchPath(compilePath(pattern), path);
}
