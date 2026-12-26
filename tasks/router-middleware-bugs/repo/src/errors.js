// HTTP error types shared by the router, request parsing and response building.

export const STATUS_TEXT = Object.freeze({
  200: 'OK',
  201: 'Created',
  204: 'No Content',
  301: 'Moved Permanently',
  302: 'Found',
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
  500: 'Internal Server Error',
  501: 'Not Implemented',
  503: 'Service Unavailable',
});

/**
 * An error that carries an HTTP status. `expose` decides whether the message
 * may be shown to clients (defaults to true for 4xx, false for 5xx).
 */
export class HttpError extends Error {
  constructor(status, message, options = {}) {
    if (!Number.isInteger(status) || status < 400 || status > 599) {
      throw new RangeError(`Invalid HTTP error status: ${status}`);
    }
    super(message ?? STATUS_TEXT[status] ?? 'Error', options.cause ? { cause: options.cause } : undefined);
    this.name = 'HttpError';
    this.status = status;
    this.expose = options.expose ?? status < 500;
    this.headers = { ...(options.headers ?? {}) };
    if (options.details !== undefined) this.details = options.details;
  }
}

export function isHttpError(err) {
  return err instanceof HttpError;
}

/** Wrap anything thrown into an HttpError (non-HTTP errors become hidden 500s). */
export function toHttpError(err) {
  if (isHttpError(err)) return err;
  return new HttpError(500, undefined, { cause: err, expose: false });
}

export function badRequest(message, details) {
  return new HttpError(400, message, { details });
}

export function notFound(message) {
  return new HttpError(404, message);
}

export function methodNotAllowed(allowed) {
  return new HttpError(405, undefined, { headers: { allow: allowed.join(', ') } });
}
