// Request context: parsed request, params, scratch state and response helpers.

function parseQuery(search) {
  const query = Object.create(null);
  const text = search.startsWith('?') ? search.slice(1) : search;
  if (!text) return query;
  for (const pair of text.split('&')) {
    if (!pair) continue;
    const eq = pair.indexOf('=');
    const decode = (s) => {
      try {
        return decodeURIComponent(s.replace(/\+/g, ' '));
      } catch {
        return s;
      }
    };
    const key = decode(eq === -1 ? pair : pair.slice(0, eq));
    const value = decode(eq === -1 ? '' : pair.slice(eq + 1));
    if (key in query) query[key] = [].concat(query[key], value);
    else query[key] = value;
  }
  return query;
}

function lowerCaseHeaders(headers = {}) {
  const out = Object.create(null);
  for (const [k, v] of Object.entries(headers)) {
    if (v !== undefined) out[k.toLowerCase()] = String(v);
  }
  return out;
}

/**
 * Build a context from `{ method, url, headers, body }`.
 * `ctx.params` is filled in by the router once a route matched.
 */
export function createContext(request) {
  if (!request || typeof request.url !== 'string') throw new TypeError('request.url must be a string');
  const method = (request.method ?? 'GET').toUpperCase();
  const hashAt = request.url.indexOf('#');
  const url = hashAt === -1 ? request.url : request.url.slice(0, hashAt);
  const queryAt = url.indexOf('?');
  const path = queryAt === -1 ? url : url.slice(0, queryAt);
  const search = queryAt === -1 ? '' : url.slice(queryAt);

  const response = { status: 404, headers: Object.create(null), body: undefined, touched: false };

  const ctx = {
    method,
    path,
    query: parseQuery(search),
    headers: lowerCaseHeaders(request.headers),
    body: request.body,
    params: {},
    state: {},
    route: null,
    response,

    get status() {
      return response.status;
    },
    set status(code) {
      response.status = code;
      response.touched = true;
    },
    set(name, value) {
      response.headers[name.toLowerCase()] = String(value);
      return ctx;
    },
    get(name) {
      return ctx.headers[name.toLowerCase()];
    },
    json(data, status = 200) {
      response.status = status;
      response.touched = true;
      response.headers['content-type'] = 'application/json';
      response.body = JSON.stringify(data);
      return ctx;
    },
    text(text, status = 200) {
      response.status = status;
      response.touched = true;
      response.headers['content-type'] = 'text/plain';
      response.body = String(text);
      return ctx;
    },
    noContent() {
      response.status = 204;
      response.touched = true;
      response.body = undefined;
      return ctx;
    },
    redirect(location, status = 302) {
      response.status = status;
      response.touched = true;
      response.headers.location = location;
      response.body = undefined;
      return ctx;
    },
  };
  return ctx;
}

/** Freeze the context's response into a plain object. */
export function toResponse(ctx) {
  const { status, headers, body } = ctx.response;
  const out = { status, headers: { ...headers }, body: body ?? '' };
  if (ctx.method === 'HEAD') out.body = '';
  return out;
}
