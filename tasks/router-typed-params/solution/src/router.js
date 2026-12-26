// Router: route registration (with groups and names), middleware, dispatch
// and error handling. `await router.handle({ method, url, headers, body })`
// returns a plain `{ status, headers, body }` object.

import { compose } from './compose.js';
import { createContext, toResponse } from './context.js';
import { HttpError, RouteDefinitionError, asHttpError } from './errors.js';
import { convertParam } from './param-types.js';
import { formatPattern, parsePattern, splitRequestPath } from './pattern.js';
import { RouteTrie } from './trie.js';
import { buildUrl } from './urls.js';

export const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];

function joinPrefix(prefix, pattern) {
  if (!prefix) return pattern;
  if (pattern === '/' || pattern === '') return prefix;
  return prefix.replace(/\/$/, '') + pattern;
}

function splitOptions(args) {
  if (args.length > 0 && args[0] !== null && typeof args[0] === 'object') {
    const [options, ...handlers] = args;
    return { options, handlers };
  }
  return { options: {}, handlers: args };
}

/**
 * A registration scope: a path prefix plus middleware that apply to every
 * route registered through it. The router itself is the root scope.
 */
class Scope {
  constructor(router, prefix, middleware) {
    this.router = router;
    this.prefix = prefix;
    this.middleware = middleware;
  }

  add(method, pattern, ...args) {
    const { options, handlers } = splitOptions(args);
    this.router.addRoute(method, joinPrefix(this.prefix, pattern), [...this.middleware, ...handlers], options);
    return this;
  }

  get(pattern, ...args) { return this.add('GET', pattern, ...args); }
  head(pattern, ...args) { return this.add('HEAD', pattern, ...args); }
  post(pattern, ...args) { return this.add('POST', pattern, ...args); }
  put(pattern, ...args) { return this.add('PUT', pattern, ...args); }
  patch(pattern, ...args) { return this.add('PATCH', pattern, ...args); }
  delete(pattern, ...args) { return this.add('DELETE', pattern, ...args); }
  options(pattern, ...args) { return this.add('OPTIONS', pattern, ...args); }
  all(pattern, ...args) { return this.add('ALL', pattern, ...args); }

  /**
   * group(prefix, ...middleware, register): routes registered inside
   * `register(scope)` get the prefix and run the middleware first.
   */
  group(prefix, ...args) {
    const register = args.pop();
    if (typeof register !== 'function') throw new TypeError('group() needs a register callback');
    const scope = new Scope(this.router, joinPrefix(this.prefix, prefix), [...this.middleware, ...args]);
    register(scope);
    return this;
  }
}

export class Router extends Scope {
  #trie = new RouteTrie();
  #routes = [];
  #byName = new Map();
  #middleware = [];
  #errorHandlers = [];

  constructor() {
    super(null, '', []);
    this.router = this;
  }

  /** Low-level registration used by every scope. */
  addRoute(method, pattern, handlers, options = {}) {
    const upper = String(method).toUpperCase();
    if (upper !== 'ALL' && !METHODS.includes(upper)) {
      throw new RouteDefinitionError(`Unknown method "${method}"`);
    }
    if (handlers.length === 0) throw new RouteDefinitionError(`No handlers for ${upper} ${pattern}`);
    const tokens = parsePattern(pattern);
    const route = {
      method: upper,
      pattern: formatPattern(tokens),
      name: options.name ?? null,
      tokens,
      chain: compose(handlers),
    };
    if (route.name !== null && this.#byName.has(route.name)) {
      throw new RouteDefinitionError(`Duplicate route name "${route.name}"`);
    }
    this.#trie.insert(tokens, upper, route);
    if (route.name !== null) this.#byName.set(route.name, route);
    this.#routes.push(route);
    return route;
  }

  /** Global middleware, run for every request (including 404/405). */
  use(...fns) {
    for (const fn of fns) {
      if (typeof fn !== 'function') throw new TypeError('use() expects functions');
      this.#middleware.push(fn);
    }
    return this;
  }

  /** Error handler `(err, ctx)`; rethrow to pass the error to the next one. */
  onError(handler) {
    this.#errorHandlers.push(handler);
    return this;
  }

  /** [{ method, pattern, name }] in registration order. */
  routes() {
    return this.#routes.map(({ method, pattern, name }) => ({ method, pattern, name }));
  }

  /** Build the URL of a named route. */
  url(name, params = {}, query = undefined) {
    const route = this.#byName.get(name);
    if (!route) throw new RouteDefinitionError(`Unknown route name "${name}"`);
    return buildUrl(route.tokens, params, query);
  }

  #allowHeader(allowed) {
    const set = new Set(allowed);
    if (set.has('ALL')) return METHODS.join(', ');
    if (set.has('GET')) set.add('HEAD');
    set.add('OPTIONS');
    return METHODS.filter((m) => set.has(m)).join(', ');
  }

  async #dispatch(ctx) {
    const segments = splitRequestPath(ctx.path);
    if (segments === null) throw new HttpError(400, 'Malformed URL path');
    const { entry, values, allowed } = this.#trie.find(ctx.method, segments);
    if (entry) {
      const params = {};
      entry.keys.forEach((key, i) => {
        params[key] = convertParam(entry.types[i], values[i]);
      });
      ctx.params = params;
      ctx.route = { method: entry.route.method, pattern: entry.route.pattern, name: entry.route.name };
      return entry.route.chain(ctx);
    }
    if (allowed.size > 0) {
      const allow = this.#allowHeader(allowed);
      if (ctx.method === 'OPTIONS') {
        ctx.set('allow', allow).noContent();
        return undefined;
      }
      throw new HttpError(405, undefined, { headers: { allow } });
    }
    throw new HttpError(404, `Cannot ${ctx.method} ${ctx.path}`);
  }

  async #handleError(err, ctx) {
    let current = err;
    for (const handler of this.#errorHandlers) {
      try {
        await handler(current, ctx);
        return;
      } catch (next) {
        current = next;
      }
    }
    const httpErr = asHttpError(current);
    for (const [k, v] of Object.entries(httpErr.headers)) ctx.set(k, v);
    ctx.json({ error: httpErr.expose ? httpErr.message : 'Internal Server Error' }, httpErr.status);
  }

  async handle(request) {
    const ctx = createContext(request);
    ctx.router = this;
    try {
      await compose(this.#middleware)(ctx, () => this.#dispatch(ctx));
      if (!ctx.response.touched) throw new HttpError(500, 'Route handler did not send a response');
    } catch (err) {
      await this.#handleError(err, ctx);
    }
    return toResponse(ctx);
  }
}

export function createRouter() {
  return new Router();
}
