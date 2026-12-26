/**
 * Assigns every request an id: the incoming `x-request-id` header when it is
 * a safe token, otherwise `generate()`. The id is stored in ctx.state.requestId
 * and echoed in the `x-request-id` response header (also on errors).
 */
const SAFE_ID = /^[A-Za-z0-9._-]{1,64}$/;

export function requestId({ generate } = {}) {
  let counter = 0;
  const nextId = generate ?? (() => `req-${++counter}`);
  return async (ctx, next) => {
    const incoming = ctx.headers['x-request-id'];
    const id = incoming && SAFE_ID.test(incoming) ? incoming : nextId();
    ctx.state.requestId = id;
    ctx.reply.header('x-request-id', id);
    try {
      await next();
    } finally {
      ctx.reply.header('x-request-id', id);
    }
  };
}
