// Koa-style middleware composition: each middleware is `(ctx, next) => any`,
// and `next()` returns a promise for the rest of the chain.

export function compose(middleware) {
  if (!Array.isArray(middleware)) throw new TypeError('compose expects an array of functions');
  for (const fn of middleware) {
    if (typeof fn !== 'function') throw new TypeError('Middleware must be functions');
  }

  return function composed(ctx, next) {
    let index = -1;

    function dispatch(i) {
      if (i <= index) return Promise.reject(new Error('next() called multiple times'));
      index = i;
      const fn = i === middleware.length ? next : middleware[i];
      if (!fn) return Promise.resolve();
      try {
        return Promise.resolve(fn(ctx, () => dispatch(i + 1)));
      } catch (err) {
        return Promise.reject(err);
      }
    }

    return dispatch(0);
  };
}

/** Run `fn` only when `predicate(ctx)` is true; otherwise skip straight to next(). */
export function when(predicate, fn) {
  return (ctx, next) => (predicate(ctx) ? fn(ctx, next) : next());
}

/** Wrap a middleware so it only runs for paths under `prefix` (segment boundary). */
export function scoped(prefix, fn) {
  const base = prefix.endsWith('/') && prefix.length > 1 ? prefix.slice(0, -1) : prefix;
  return when((ctx) => base === '/' || ctx.req.path === base || ctx.req.path.startsWith(`${base}/`), fn);
}
