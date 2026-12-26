import { HttpError } from '../app.js';

/**
 * CORS middleware.
 *   origins:  array of allowed origins, or '*' (default '*')
 *   methods:  methods advertised on preflight (default GET,HEAD,POST,PUT,PATCH,DELETE)
 *   headers:  allowed request headers on preflight (default: echo the request's)
 *   maxAge:   seconds for access-control-max-age (optional)
 * Requests from a disallowed origin get a 403. Preflights are answered with 204.
 */
export function cors({ origins = '*', methods, headers, maxAge } = {}) {
  const allowMethods = (methods ?? ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']).join(', ');
  const isAllowed = (origin) => origins === '*' || origins.includes(origin);

  return async (ctx, next) => {
    const origin = ctx.headers.origin;
    if (origin === undefined) return next();
    if (!isAllowed(origin)) throw new HttpError(403, `Origin ${origin} is not allowed`, { code: 'CORS_ORIGIN' });

    ctx.reply.header('access-control-allow-origin', origins === '*' ? '*' : origin);
    if (origins !== '*') ctx.reply.header('vary', 'Origin');

    const preflight = ctx.method === 'OPTIONS' && ctx.headers['access-control-request-method'] !== undefined;
    if (!preflight) return next();

    ctx.reply.header('access-control-allow-methods', allowMethods);
    const requested = headers ? headers.join(', ') : ctx.headers['access-control-request-headers'];
    if (requested) ctx.reply.header('access-control-allow-headers', requested);
    if (maxAge !== undefined) ctx.reply.header('access-control-max-age', String(maxAge));
    ctx.reply.code(204).send('');
    return undefined;
  };
}
