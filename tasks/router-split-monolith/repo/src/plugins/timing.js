/**
 * Adds a `server-timing: total;dur=<ms>` header. `now` is injectable so that
 * tests are deterministic (defaults to performance.now).
 */
export function timing({ now = () => performance.now() } = {}) {
  return async (ctx, next) => {
    const start = now();
    try {
      await next();
    } finally {
      const dur = Math.max(0, now() - start);
      ctx.reply.header('server-timing', `total;dur=${Number(dur.toFixed(1))}`);
    }
  };
}
