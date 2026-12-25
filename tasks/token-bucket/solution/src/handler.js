// Dispatches plain request objects ({ method, path, body }) to route functions.
import { routeKey } from './routes.js';

export function createHandler({ routes, limiter } = {}) {
  return async function handle(req) {
    if (limiter && !limiter.tryRemove(1)) {
      return { status: 429, body: { error: 'rate_limited', retryAfterMs: limiter.retryAfterMs(1) } };
    }
    const route = routes[routeKey(req.method, req.path)];
    if (!route) return { status: 404, body: { error: 'not_found' } };
    return { status: 200, body: await route(req) };
  };
}
