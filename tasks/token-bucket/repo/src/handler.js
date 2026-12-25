// Dispatches plain request objects ({ method, path, body }) to route functions.
import { routeKey } from './routes.js';

export function createHandler({ routes }) {
  return async function handle(req) {
    const route = routes[routeKey(req.method, req.path)];
    if (!route) return { status: 404, body: { error: 'not_found' } };
    return { status: 200, body: await route(req) };
  };
}
