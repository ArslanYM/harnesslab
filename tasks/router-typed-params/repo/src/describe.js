// Human-readable route listings, e.g. for a `routes` CLI command.

const METHOD_ORDER = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'ALL'];

function compareRoutes(a, b) {
  if (a.pattern !== b.pattern) return a.pattern < b.pattern ? -1 : 1;
  return METHOD_ORDER.indexOf(a.method) - METHOD_ORDER.indexOf(b.method);
}

/**
 * Render routes (as returned by router.routes()) as an aligned table:
 *
 *   GET     /users/:id   users.show
 *   DELETE  /users/:id
 *
 * Rows are sorted by pattern, then by method; trailing spaces are trimmed.
 */
export function describeRoutes(routes) {
  const rows = routes.slice().sort(compareRoutes);
  const methodWidth = Math.max(0, ...rows.map((r) => r.method.length)) + 2;
  const patternWidth = Math.max(0, ...rows.map((r) => r.pattern.length)) + 2;
  return rows
    .map((r) => `${r.method.padEnd(methodWidth)}${r.pattern.padEnd(patternWidth)}${r.name ?? ''}`.trimEnd())
    .join('\n');
}

/** Group routes by pattern: { "/users/:id": ["GET", "DELETE"] }. */
export function methodsByPattern(routes) {
  const out = {};
  for (const r of routes.slice().sort(compareRoutes)) {
    (out[r.pattern] ??= []).push(r.method);
  }
  return out;
}
