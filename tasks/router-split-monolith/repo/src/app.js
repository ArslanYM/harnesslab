// relay: a tiny HTTP application framework that runs without sockets.
// `await app.handle({ method, url, headers, body })` -> { status, headers, body }.
//
// Everything lives in this one file for now: errors, path compilation,
// middleware composition, request parsing, the reply builder and the app.

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export const STATUS_CODES = Object.freeze({
  200: 'OK',
  201: 'Created',
  202: 'Accepted',
  204: 'No Content',
  301: 'Moved Permanently',
  302: 'Found',
  303: 'See Other',
  304: 'Not Modified',
  307: 'Temporary Redirect',
  308: 'Permanent Redirect',
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  409: 'Conflict',
  413: 'Payload Too Large',
  415: 'Unsupported Media Type',
  422: 'Unprocessable Entity',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
});

export class HttpError extends Error {
  constructor(status, message, { expose, headers, code } = {}) {
    if (!Number.isInteger(status) || status < 400 || status > 599) {
      throw new TypeError(`HttpError status must be an integer 400-599, got ${status}`);
    }
    super(message ?? STATUS_CODES[status] ?? `HTTP ${status}`);
    this.name = 'HttpError';
    this.status = status;
    this.expose = expose ?? status < 500;
    this.headers = Object.freeze({ ...(headers ?? {}) });
    this.code = code ?? null;
  }

  /** Body used by the default error handler. */
  toJSON() {
    const message = this.expose ? this.message : STATUS_CODES[this.status] ?? 'Error';
    const error = { status: this.status, message };
    if (this.code !== null) error.code = this.code;
    return { error };
  }
}

/** Thrown when a route or pattern is defined incorrectly. */
export class RouteError extends Error {
  constructor(message, pattern) {
    super(message);
    this.name = 'RouteError';
    this.pattern = pattern;
  }
}

function toHttpError(err) {
  return err instanceof HttpError ? err : new HttpError(500, undefined, { expose: false });
}

// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------

const PATH_CACHE = new Map();
const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*/;

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Rank of each segment kind for specificity sorting (higher = more specific).
const RANK = { static: 4, constrained: 3, param: 2, optional: 1, wildcard: 0 };

function parseSegment(segment, pattern, isLast) {
  if (segment === '*') {
    if (!isLast) throw new RouteError(`Wildcard must be the last segment in "${pattern}"`, pattern);
    return { kind: 'wildcard', key: '*', source: '(?:/(.*))?' };
  }
  if (!segment.startsWith(':')) {
    if (/[:*()?]/.test(segment)) throw new RouteError(`Unexpected character in segment "${segment}" of "${pattern}"`, pattern);
    return { kind: 'static', source: `/${escapeRegex(segment)}` };
  }
  const nameMatch = NAME_RE.exec(segment.slice(1));
  if (!nameMatch) throw new RouteError(`Missing parameter name in "${pattern}"`, pattern);
  const key = nameMatch[0];
  let rest = segment.slice(1 + key.length);
  let inner = '[^/]+';
  let kind = 'param';
  if (rest.startsWith('(')) {
    const close = rest.lastIndexOf(')');
    if (close === -1) throw new RouteError(`Unbalanced parenthesis in "${pattern}"`, pattern);
    inner = rest.slice(1, close);
    if (inner === '') throw new RouteError(`Empty constraint for "${key}" in "${pattern}"`, pattern);
    if (inner.includes('(')) throw new RouteError(`Capturing groups are not allowed in "${pattern}"`, pattern);
    try {
      new RegExp(inner);
    } catch {
      throw new RouteError(`Invalid constraint for "${key}" in "${pattern}"`, pattern);
    }
    rest = rest.slice(close + 1);
    kind = 'constrained';
  }
  if (rest === '?') {
    if (!isLast) throw new RouteError(`Optional parameter "${key}" must be last in "${pattern}"`, pattern);
    return { kind: 'optional', key, source: `(?:/(${inner}))?` };
  }
  if (rest !== '') throw new RouteError(`Unexpected "${rest}" after parameter "${key}" in "${pattern}"`, pattern);
  return { kind, key, source: `/(${inner})` };
}

/**
 * Compile a pattern into a frozen { pattern, regex, keys, ranks } object.
 * Results are cached: compiling the same pattern twice returns the same object.
 */
export function compilePath(pattern) {
  if (typeof pattern !== 'string') throw new RouteError('Pattern must be a string', pattern);
  const cached = PATH_CACHE.get(pattern);
  if (cached) return cached;
  if (!pattern.startsWith('/')) throw new RouteError(`Pattern must start with "/": "${pattern}"`, pattern);

  const body = pattern.length > 1 && pattern.endsWith('/') ? pattern.slice(0, -1) : pattern;
  const segments = body === '/' ? [] : body.slice(1).split('/');
  const keys = [];
  const ranks = [];
  let source = '';
  segments.forEach((segment, i) => {
    if (segment === '') throw new RouteError(`Empty segment in "${pattern}"`, pattern);
    const parsed = parseSegment(segment, pattern, i === segments.length - 1);
    if (parsed.key !== undefined) {
      if (keys.includes(parsed.key)) throw new RouteError(`Duplicate parameter "${parsed.key}" in "${pattern}"`, pattern);
      keys.push(parsed.key);
    }
    ranks.push(RANK[parsed.kind]);
    source += parsed.source;
  });
  const regex = new RegExp(`^${source}/?$`);
  const compiled = Object.freeze({ pattern, regex, keys: Object.freeze(keys), ranks: Object.freeze(ranks) });
  PATH_CACHE.set(pattern, compiled);
  return compiled;
}

/**
 * Match a pathname. Returns a params object (optional params that are absent
 * are left out) or null. Malformed percent-encoding is a 400 HttpError.
 */
export function matchPath(compiled, pathname) {
  const m = compiled.regex.exec(pathname === '' ? '/' : pathname);
  if (!m) return null;
  const params = {};
  compiled.keys.forEach((key, i) => {
    const raw = m[i + 1];
    if (raw === undefined) return;
    try {
      params[key] = decodeURIComponent(raw);
    } catch {
      throw new HttpError(400, `Invalid URL encoding in "${key}"`);
    }
  });
  return params;
}

function compareRoutes(a, b) {
  const n = Math.max(a.path.ranks.length, b.path.ranks.length);
  for (let i = 0; i < n; i++) {
    const ra = a.path.ranks[i] ?? -1;
    const rb = b.path.ranks[i] ?? -1;
    if (ra !== rb) return rb - ra;
  }
  return a.order - b.order;
}

// ---------------------------------------------------------------------------
// Middleware composition
// ---------------------------------------------------------------------------

export function compose(middleware) {
  if (!Array.isArray(middleware)) throw new TypeError('compose() expects an array');
  middleware.forEach((fn, i) => {
    if (typeof fn !== 'function') throw new TypeError(`Middleware at index ${i} is not a function`);
  });
  return (ctx, next) => {
    let last = -1;
    const dispatch = async (i) => {
      if (i <= last) throw new Error('next() called multiple times');
      last = i;
      const fn = i === middleware.length ? next : middleware[i];
      if (!fn) return undefined;
      return fn(ctx, () => dispatch(i + 1));
    };
    return dispatch(0);
  };
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

const KNOWN_METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];

function decodeQueryPart(text) {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    return text;
  }
}

function parseQuery(search) {
  const out = {};
  for (const pair of search.replace(/^\?/, '').split('&')) {
    if (pair === '') continue;
    const eq = pair.indexOf('=');
    const key = decodeQueryPart(eq === -1 ? pair : pair.slice(0, eq));
    const value = decodeQueryPart(eq === -1 ? '' : pair.slice(eq + 1));
    if (Object.hasOwn(out, key)) out[key] = [].concat(out[key], value);
    else out[key] = value;
  }
  return out;
}

/** Normalise a raw request description. Throws HttpError(400) on bad input. */
export function parseRequest(raw) {
  if (raw === null || typeof raw !== 'object') throw new HttpError(400, 'Request must be an object');
  const method = String(raw.method ?? 'GET').toUpperCase();
  if (!KNOWN_METHODS.includes(method)) throw new HttpError(501, `Method ${method} not implemented`);
  const url = String(raw.url ?? '/');
  const [beforeHash] = url.split('#');
  const q = beforeHash.indexOf('?');
  const path = q === -1 ? beforeHash : beforeHash.slice(0, q);
  if (!path.startsWith('/')) throw new HttpError(400, `Invalid request path "${path}"`);
  const headers = {};
  for (const [k, v] of Object.entries(raw.headers ?? {})) headers[k.toLowerCase()] = String(v);
  return {
    method,
    url,
    path,
    query: parseQuery(q === -1 ? '' : beforeHash.slice(q)),
    headers,
    body: raw.body,
  };
}

// ---------------------------------------------------------------------------
// Replies
// ---------------------------------------------------------------------------

export function createReply() {
  const reply = {
    status: 200,
    headers: {},
    body: undefined,
    sent: false,
    code(status) {
      reply.status = status;
      return reply;
    },
    header(name, value) {
      reply.headers[name.toLowerCase()] = String(value);
      return reply;
    },
    getHeader(name) {
      return reply.headers[name.toLowerCase()];
    },
    type(contentType) {
      return reply.header('content-type', contentType);
    },
    send(payload) {
      reply.body = payload;
      reply.sent = true;
      return reply;
    },
    json(data, status) {
      if (status !== undefined) reply.status = status;
      reply.type('application/json');
      return reply.send(JSON.stringify(data));
    },
    redirect(location, status = 302) {
      reply.status = status;
      reply.header('location', location);
      return reply.send('');
    },
  };
  return reply;
}

/**
 * Serialise a reply into { status, headers, body }:
 * - objects (not strings) become JSON, strings default to text/plain;
 * - content-length is the UTF-8 byte length of the serialised body;
 * - 204 and 304 drop body, content-type and content-length;
 * - HEAD keeps the headers but drops the body.
 */
export function finalizeReply(reply, method) {
  const headers = { ...reply.headers };
  if (reply.status === 204 || reply.status === 304) {
    delete headers['content-type'];
    delete headers['content-length'];
    return { status: reply.status, headers, body: '' };
  }
  let body = reply.body;
  if (body === undefined || body === null) body = '';
  else if (typeof body !== 'string') {
    body = JSON.stringify(body);
    headers['content-type'] ??= 'application/json';
  } else if (body !== '') {
    headers['content-type'] ??= 'text/plain; charset=utf-8';
  }
  headers['content-length'] = String(Buffer.byteLength(body));
  return { status: reply.status, headers, body: method === 'HEAD' ? '' : body };
}

// ---------------------------------------------------------------------------
// Application
// ---------------------------------------------------------------------------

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
