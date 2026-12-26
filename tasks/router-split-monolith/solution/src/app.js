// relay: a tiny HTTP application framework that runs without sockets.
// `await app.handle({ method, url, headers, body })` -> { status, headers, body }.
//
// The building blocks live in src/core/; this module wires them into an app.

import { compose } from './core/compose.js';
import { HttpError, RouteError, toHttpError } from './core/errors.js';
import { compareRoutes, compilePath, matchPath } from './core/path.js';
import { createReply, finalizeReply } from './core/reply.js';
import { KNOWN_METHODS, parseRequest } from './core/request.js';

export { STATUS_CODES, HttpError, RouteError } from './core/errors.js';
export { compilePath, matchPath } from './core/path.js';
export { compose } from './core/compose.js';
export { parseRequest } from './core/request.js';
export { createReply, finalizeReply } from './core/reply.js';

function joinPath(prefix, path) {
  const p = prefix.replace(/\/+$/, '');
  if (path === '/') return p || '/';
  return p + path;
}

export function createApp(options = {}) {
  const basePath = options.basePath ?? '';
  const routes = [];
  const globalMiddleware = [];
  const errorHandlers = [];
  const responseHooks = [];
  const decorations = new Map();
  let order = 0;
  let sorted = null;

  function addRoute(method, path, handlers) {
    const upper = method === '*' ? '*' : String(method).toUpperCase();
    if (upper !== '*' && !KNOWN_METHODS.includes(upper)) throw new RouteError(`Unknown method "${method}"`, path);
    if (handlers.length === 0) throw new RouteError(`Route "${upper} ${path}" has no handlers`, path);
    const fullPath = joinPath(basePath, path);
    routes.push({ method: upper, path: compilePath(fullPath), handlers, run: compose(handlers), order: order++ });
    sorted = null;
  }

  function findRoute(method, path) {
    sorted ??= routes.slice().sort(compareRoutes);
    const allowed = new Set();
    let best = null;
    for (const route of sorted) {
      const params = matchPath(route.path, path);
      if (params === null) continue;
      if (route.method === '*') KNOWN_METHODS.forEach((m) => allowed.add(m));
      else allowed.add(route.method);
      const ok = route.method === '*' || route.method === method || (method === 'HEAD' && route.method === 'GET');
      if (ok && best === null) best = { route, params };
    }
    if (allowed.has('GET')) allowed.add('HEAD');
    return { best, allowed: KNOWN_METHODS.filter((m) => allowed.has(m)) };
  }

  async function runErrorHandlers(err, ctx) {
    let current = err;
    for (const handler of errorHandlers) {
      try {
        await handler(current, ctx);
        if (ctx.reply.sent) return;
      } catch (thrown) {
        current = thrown;
      }
    }
    const httpErr = toHttpError(current);
    for (const [k, v] of Object.entries(httpErr.headers)) ctx.reply.header(k, v);
    ctx.reply.json(httpErr.toJSON(), httpErr.status);
  }

  const app = {
    use(pathOrFn, ...fns) {
      if (typeof pathOrFn === 'string') {
        const prefix = joinPath(basePath, pathOrFn).replace(/\/+$/, '');
        for (const fn of fns) {
          if (typeof fn !== 'function') throw new TypeError('Middleware must be a function');
          globalMiddleware.push((ctx, next) =>
            ctx.path === prefix || ctx.path.startsWith(`${prefix}/`) || prefix === '' ? fn(ctx, next) : next(),
          );
        }
        return app;
      }
      for (const fn of [pathOrFn, ...fns]) {
        if (typeof fn !== 'function') throw new TypeError('Middleware must be a function');
        globalMiddleware.push(fn);
      }
      return app;
    },
    route(method, path, ...handlers) {
      addRoute(method, path, handlers);
      return app;
    },
    get: (path, ...h) => app.route('GET', path, ...h),
    post: (path, ...h) => app.route('POST', path, ...h),
    put: (path, ...h) => app.route('PUT', path, ...h),
    patch: (path, ...h) => app.route('PATCH', path, ...h),
    delete: (path, ...h) => app.route('DELETE', path, ...h),
    all: (path, ...h) => app.route('*', path, ...h),
    /** Copy another app's routes under `prefix` (its middleware run first). */
    mount(prefix, child) {
      for (const r of child.routes()) {
        addRoute(r.method, joinPath(prefix, r.pattern), [...child.middleware(), ...r.handlers]);
      }
      return app;
    },
    onError(handler) {
      errorHandlers.push(handler);
      return app;
    },
    /** Hook `(ctx, response) => void` called with the final response object. */
    onResponse(hook) {
      responseHooks.push(hook);
      return app;
    },
    decorate(name, value) {
      if (decorations.has(name)) throw new Error(`Decoration "${name}" already exists`);
      decorations.set(name, value);
      return app;
    },
    routes() {
      return routes.map((r) => ({ method: r.method, pattern: r.path.pattern, handlers: r.handlers.slice() }));
    },
    middleware() {
      return globalMiddleware.slice();
    },
    async handle(raw) {
      const reply = createReply();
      let ctx;
      try {
        const req = parseRequest(raw);
        ctx = { ...req, params: {}, state: {}, reply, app };
        for (const [name, value] of decorations) ctx[name] = value;
      } catch (err) {
        ctx = { method: 'GET', path: '/', params: {}, state: {}, reply, app };
        await runErrorHandlers(err, ctx);
        const response = finalizeReply(reply, ctx.method);
        for (const hook of responseHooks) hook(ctx, response);
        return response;
      }
      try {
        await compose(globalMiddleware)(ctx, async () => {
          const { best, allowed } = findRoute(ctx.method, ctx.path);
          if (best) {
            ctx.params = best.params;
            await best.route.run(ctx);
            if (!reply.sent) throw new HttpError(500, 'Handler did not send a reply', { expose: true });
            return;
          }
          if (allowed.length > 0) throw new HttpError(405, undefined, { headers: { allow: allowed.join(', ') } });
          throw new HttpError(404, `Route ${ctx.method} ${ctx.path} not found`, { code: 'ROUTE_NOT_FOUND' });
        });
      } catch (err) {
        await runErrorHandlers(err, ctx);
      }
      const response = finalizeReply(reply, ctx.method);
      for (const hook of responseHooks) hook(ctx, response);
      return response;
    },
  };
  return app;
}
