// Onion-style middleware composition: middleware are `(ctx, next) => any`.

export function compose(fns) {
  for (const fn of fns) {
    if (typeof fn !== 'function') throw new TypeError(`Middleware must be a function, got ${typeof fn}`);
  }
  return function run(ctx, last) {
    let called = -1;
    const step = (i) => {
      if (i <= called) return Promise.reject(new Error('next() called multiple times'));
      called = i;
      const fn = i < fns.length ? fns[i] : last;
      if (!fn) return Promise.resolve();
      try {
        return Promise.resolve(fn(ctx, () => step(i + 1)));
      } catch (err) {
        return Promise.reject(err);
      }
    };
    return step(0);
  };
}
