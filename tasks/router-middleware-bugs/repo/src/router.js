// The router: route table, middleware pipeline and error handling.
// `router.handle(request)` is a pure async function from a plain request
// description to a plain { status, headers, body } response.

import { compose, scoped } from './compose.js';
import { HttpError, STATUS_TEXT, methodNotAllowed, notFound, toHttpError } from './errors.js';
import { buildPath, compareSpecificity, compilePattern } from './path-pattern.js';
import { stringifyQuery } from './query.js';
import { METHODS, createRequest } from './request.js';
import { createResponse, finalizeResponse } from './response.js';

function joinPaths(prefix, pattern) {
  const base = prefix.endsWith('/') ? prefix.slice(0, -1) : prefix;
  if (pattern === '/' || pattern === '') return base || '/';
  return `${base}${pattern}`;
}

function normalizeMethods(method) {
  const list = Array.isArray(method) ? method : [method];
  return list.map((m) => {
    const upper = String(m).toUpperCase();
    if (upper !== '*' && !METHODS.includes(upper)) throw new TypeError(`Unknown HTTP method: ${m}`);
    return upper;
  });
}

export class Router {
  #routes = [];
  #sorted = null;
  #middleware = [];
  #errorHandlers = [];
  #notFoundHandler = null;
  #named = new Map();
  #seq = 0;

  /**
   * @param {object} [options]
   * @param {boolean} [options.autoOptions=true] answer OPTIONS requests with 204 + Allow
   */
  constructor(options = {}) {
    this.autoOptions = options.autoOptions ?? true;
  }

  /** use([prefix], ...middleware): register global (optionally path-scoped) middleware. */
  use(...args) {
    const prefix = typeof args[0] === 'string' ? args.shift() : null;
    if (args.length === 0) throw new TypeError('use() needs at least one middleware');
    for (const fn of args) {
      if (typeof fn !== 'function') throw new TypeError('Middleware must be functions');
      this.#middleware.push(prefix ? scoped(prefix, fn) : fn);
    }
    return this;
  }

  /**
   * route(method, pattern, [options], ...handlers)
   * `method` may be a string, an array of strings, or "*" for any method.
   * `options.name` registers the route for reverse routing with url().
   */
  route(method, pattern, ...rest) {
    const options = rest.length && typeof rest[0] === 'object' && rest[0] !== null ? rest.shift() : {};
    if (rest.length === 0) throw new TypeError(`Route ${pattern} needs at least one handler`);
    const methods = normalizeMethods(method);
    const compiled = compilePattern(pattern);
    const route = {
      id: this.#seq++,
      methods,
      pattern,
      compiled,
      name: options.name ?? null,
      handlers: rest,
      chain: compose(rest),
    };
    if (route.name) {
      if (this.#named.has(route.name)) throw new Error(`Duplicate route name "${route.name}"`);
      this.#named.set(route.name, route);
    }
    this.#routes.push(route);
    this.#sorted = null;
    return this;
  }

  get(pattern, ...rest) { return this.route('GET', pattern, ...rest); }
  head(pattern, ...rest) { return this.route('HEAD', pattern, ...rest); }
  post(pattern, ...rest) { return this.route('POST', pattern, ...rest); }
  put(pattern, ...rest) { return this.route('PUT', pattern, ...rest); }
  patch(pattern, ...rest) { return this.route('PATCH', pattern, ...rest); }
  delete(pattern, ...rest) { return this.route('DELETE', pattern, ...rest); }
  options(pattern, ...rest) { return this.route('OPTIONS', pattern, ...rest); }
  all(pattern, ...rest) { return this.route('*', pattern, ...rest); }

  /**
   * Copy every route of `child` under `prefix`. The child's middleware runs
   * (in order, before the route handlers) only for the child's routes.
   * Changes made to `child` after mounting are not picked up.
   */
  mount(prefix, child) {
    if (!(child instanceof Router)) throw new TypeError('mount() expects a Router');
    const childMiddleware = child.#middleware.slice();
    for (const route of child.#routes) {
      const options = route.name ? { name: route.name } : {};
      this.route(route.methods, joinPaths(prefix, route.pattern), options, ...childMiddleware, ...route.handlers);
    }
    return this;
  }

  /** Register an error handler `(err, ctx)`. Rethrowing passes the error on. */
  onError(handler) {
    if (typeof handler !== 'function') throw new TypeError('Error handlers must be functions');
    this.#errorHandlers.push(handler);
    return this;
  }

  /** Replace the default 404 behaviour with a handler `(ctx)`. */
  setNotFound(handler) {
    this.#notFoundHandler = handler;
    return this;
  }

  /** Reverse routing: build the path of a named route. */
  url(name, params = {}, query) {
    const route = this.#named.get(name);
    if (!route) throw new Error(`Unknown route name "${name}"`);
    const path = buildPath(route.compiled, params);
    const qs = query ? stringifyQuery(query) : '';
    return qs ? `${path}?${qs}` : path;
  }

  /** Registered routes in registration order, for introspection. */
  routes() {
    return this.#routes.map((r) => ({ methods: r.methods.slice(), pattern: r.pattern, name: r.name }));
  }

  #sortedRoutes() {
    if (!this.#sorted) {
      this.#sorted = this.#routes.slice().sort((a, b) => compareSpecificity(a.compiled, b.compiled) || a.id - b.id);
    }
    return this.#sorted;
  }

  /**
   * Find the route for a method and path. Returns { route, params, allowed }
   * where `allowed` lists the methods any matching route accepts.
   */
  #find(method, path) {
    let exact = null;
    let headFallback = null;
    const allowed = new Set();
    for (const route of this.#sortedRoutes()) {
      const params = route.compiled.match(path);
      if (!params) continue;
      for (const m of route.methods) allowed.add(m);
      const accepts = route.methods.includes('*') || route.methods.includes(method);
      if (accepts && !exact) exact = { route, params };
      if (!headFallback && method === 'HEAD' && route.methods.includes('GET')) headFallback = { route, params };
    }
    const chosen = exact ?? headFallback;
    return { route: chosen?.route ?? null, params: chosen?.params ?? {}, allowed: this.#allowList(allowed) };
  }

  #allowList(set) {
    if (set.size === 0) return [];
    if (set.has('*')) return METHODS.slice();
    if (set.has('GET')) set.add('HEAD');
    if (this.autoOptions) set.add('OPTIONS');
    return METHODS.filter((m) => set.has(m));
  }

  /** Public helper: which methods would be accepted for `path`. */
  allowedMethods(path) {
    return this.#find('OPTIONS', path).allowed;
  }

  async #dispatch(ctx) {
    const { method, path } = ctx.req;
    const found = this.#find(method, path);
    if (found.route) {
      ctx.params = found.params;
      ctx.route = { pattern: found.route.pattern, name: found.route.name };
      return found.route.chain(ctx);
    }
    if (found.allowed.length > 0) {
      if (method === 'OPTIONS' && this.autoOptions) {
        ctx.res.set('allow', found.allowed.join(', ')).empty(204);
        return undefined;
      }
      throw methodNotAllowed(found.allowed);
    }
    if (this.#notFoundHandler) return this.#notFoundHandler(ctx);
    throw notFound(`No route for ${method} ${path}`);
  }

  async #handleError(err, ctx) {
    let current = err;
    for (const handler of this.#errorHandlers) {
      try {
        await handler(current, ctx);
        return;
      } catch (rethrown) {
        current = rethrown;
      }
    }
    Router.defaultErrorHandler(current, ctx);
  }

  /** Renders `{ error: message }` JSON; hides messages of non-exposed errors. */
  static defaultErrorHandler(err, ctx) {
    const httpErr = toHttpError(err);
    const message = httpErr.expose ? httpErr.message : STATUS_TEXT[httpErr.status] ?? 'Error';
    ctx.res.status(httpErr.status);
    ctx.res.set(httpErr.headers);
    ctx.res.json({ error: message });
  }

  async handle(input) {
    const res = createResponse();
    const ctx = { req: null, res, params: {}, state: {}, route: null, router: this };
    try {
      ctx.req = createRequest(input);
    } catch (err) {
      Router.defaultErrorHandler(err instanceof HttpError ? err : toHttpError(err), ctx);
      return finalizeResponse(res, String(input?.method ?? 'GET').toUpperCase());
    }
    const pipeline = compose(this.#middleware);
    try {
      await pipeline(ctx, () => this.#dispatch(ctx));
    } catch (err) {
      await this.#handleError(err, ctx);
    }
    return finalizeResponse(res, ctx.req.method);
  }
}

export function createRouter(options) {
  return new Router(options);
}
