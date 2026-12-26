// Error classes and status texts.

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

/** Wrap anything thrown into an HttpError (non-HTTP errors become hidden 500s). */
export function toHttpError(err) {
  return err instanceof HttpError ? err : new HttpError(500, undefined, { expose: false });
}
