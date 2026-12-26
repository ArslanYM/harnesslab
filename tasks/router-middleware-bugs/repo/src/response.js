// Mutable response builder used by handlers, plus serialisation into the
// plain { status, headers, body } object the router returns.

import { STATUS_TEXT } from './errors.js';

const NO_BODY_STATUSES = new Set([204, 304]);

export function createResponse() {
  const state = { status: 200, headers: Object.create(null), body: undefined };

  const res = {
    get statusCode() {
      return state.status;
    },
    get body() {
      return state.body;
    },
    set body(value) {
      state.body = value;
    },
    status(code) {
      if (!Number.isInteger(code) || code < 100 || code > 599) {
        throw new RangeError(`Invalid status code: ${code}`);
      }
      state.status = code;
      return res;
    },
    set(name, value) {
      if (typeof name === 'object' && name !== null) {
        for (const [k, v] of Object.entries(name)) res.set(k, v);
        return res;
      }
      state.headers[String(name).toLowerCase()] = Array.isArray(value) ? value.join(', ') : String(value);
      return res;
    },
    get(name) {
      return state.headers[String(name).toLowerCase()];
    },
    has(name) {
      return String(name).toLowerCase() in state.headers;
    },
    remove(name) {
      delete state.headers[String(name).toLowerCase()];
      return res;
    },
    type(contentType) {
      return res.set('content-type', contentType);
    },
    json(data, status) {
      if (status !== undefined) res.status(status);
      res.type('application/json; charset=utf-8');
      state.body = JSON.stringify(data);
      return res;
    },
    text(text, status) {
      if (status !== undefined) res.status(status);
      res.type('text/plain; charset=utf-8');
      state.body = String(text);
      return res;
    },
    html(markup, status) {
      if (status !== undefined) res.status(status);
      res.type('text/html; charset=utf-8');
      state.body = String(markup);
      return res;
    },
    redirect(location, status = 302) {
      if (![301, 302, 303, 307, 308].includes(status)) {
        throw new RangeError(`Invalid redirect status: ${status}`);
      }
      res.status(status).set('location', location);
      res.text(`${STATUS_TEXT[status] ?? 'Redirect'}. Redirecting to ${location}`);
      return res;
    },
    empty(status = 204) {
      res.status(status);
      state.body = undefined;
      return res;
    },
    /** Snapshot of the current state (used by finalizeResponse). */
    snapshot() {
      return { status: state.status, headers: { ...state.headers }, body: state.body };
    },
  };
  return res;
}

/** Turn whatever a handler put in `res.body` into a string, setting content-type if missing. */
export function serializeBody(body, headers) {
  if (body === undefined || body === null) return '';
  if (typeof body === 'string') {
    if (!headers['content-type']) headers['content-type'] = 'text/plain; charset=utf-8';
    return body;
  }
  if (body instanceof Uint8Array) {
    if (!headers['content-type']) headers['content-type'] = 'application/octet-stream';
    return Buffer.from(body).toString('latin1');
  }
  if (!headers['content-type']) headers['content-type'] = 'application/json; charset=utf-8';
  return JSON.stringify(body);
}

/**
 * Produce the final plain response for a request method.
 * - 204/304 never carry a body, content-type or content-length.
 * - Every other response gets a content-length (in bytes).
 * - HEAD responses carry the same headers as GET but no body.
 */
export function finalizeResponse(res, method) {
  const { status, headers, body: raw } = res.snapshot();
  if (NO_BODY_STATUSES.has(status)) {
    delete headers['content-type'];
    delete headers['content-length'];
    return { status, headers, body: '' };
  }
  let body = serializeBody(raw, headers);
  if (method === 'HEAD') body = '';
  const encoding = raw instanceof Uint8Array ? 'latin1' : 'utf8';
  headers['content-length'] = String(Buffer.byteLength(body, encoding));
  return { status, headers, body };
}
