import { HttpError } from '../app.js';

function bodySize(body) {
  if (body === undefined || body === null) return 0;
  if (typeof body === 'string') return Buffer.byteLength(body);
  if (body instanceof Uint8Array) return body.byteLength;
  return Buffer.byteLength(JSON.stringify(body));
}

/** Reject requests whose body is larger than `maxBytes` with a 413. */
export function bodyLimit(maxBytes) {
  if (!Number.isInteger(maxBytes) || maxBytes < 0) throw new TypeError('bodyLimit expects a non-negative integer');
  return (ctx, next) => {
    const declared = ctx.headers['content-length'];
    const size = declared !== undefined ? Number(declared) : bodySize(ctx.body);
    if (Number.isNaN(size)) throw new HttpError(400, 'Invalid content-length');
    if (size > maxBytes) {
      throw new HttpError(413, `Body of ${size} bytes exceeds limit of ${maxBytes}`, { code: 'BODY_TOO_LARGE' });
    }
    return next();
  };
}
