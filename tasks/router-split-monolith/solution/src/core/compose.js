// Koa-style middleware composition.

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
