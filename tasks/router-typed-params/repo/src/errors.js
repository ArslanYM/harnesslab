// Error classes used across the router.

const REASONS = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  409: 'Conflict',
  422: 'Unprocessable Entity',
  500: 'Internal Server Error',
  503: 'Service Unavailable',
};

export function reasonPhrase(status) {
  return REASONS[status] ?? (status >= 500 ? 'Server Error' : 'Client Error');
}

/** An error with an HTTP status. 4xx messages are shown to clients, 5xx are not. */
export class HttpError extends Error {
  constructor(status, message, { headers = {}, expose, cause } = {}) {
    super(message ?? reasonPhrase(status), cause === undefined ? undefined : { cause });
    this.name = 'HttpError';
    this.status = status;
    this.headers = { ...headers };
    this.expose = expose ?? (status >= 400 && status < 500);
  }
}

/**
 * Thrown synchronously while routes are being defined (bad pattern, duplicate
 * route, unknown name...). Never produced while handling a request.
 */
export class RouteDefinitionError extends Error {
  constructor(message) {
    super(message);
    this.name = 'RouteDefinitionError';
  }
}

export function asHttpError(err) {
  if (err instanceof HttpError) return err;
  return new HttpError(500, undefined, { cause: err, expose: false });
}
