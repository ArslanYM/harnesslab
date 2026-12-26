// Reply builder and serialisation.

export function createReply() {
  const reply = {
    status: 200,
    headers: {},
    body: undefined,
    sent: false,
    code(status) {
      reply.status = status;
      return reply;
    },
    header(name, value) {
      reply.headers[name.toLowerCase()] = String(value);
      return reply;
    },
    getHeader(name) {
      return reply.headers[name.toLowerCase()];
    },
    type(contentType) {
      return reply.header('content-type', contentType);
    },
    send(payload) {
      reply.body = payload;
      reply.sent = true;
      return reply;
    },
    json(data, status) {
      if (status !== undefined) reply.status = status;
      reply.type('application/json');
      return reply.send(JSON.stringify(data));
    },
    redirect(location, status = 302) {
      reply.status = status;
      reply.header('location', location);
      return reply.send('');
    },
  };
  return reply;
}

/**
 * Serialise a reply into { status, headers, body }:
 * - objects (not strings) become JSON, strings default to text/plain;
 * - content-length is the UTF-8 byte length of the serialised body;
 * - 204 and 304 drop body, content-type and content-length;
 * - HEAD keeps the headers but drops the body.
 */
export function finalizeReply(reply, method) {
  const headers = { ...reply.headers };
  if (reply.status === 204 || reply.status === 304) {
    delete headers['content-type'];
    delete headers['content-length'];
    return { status: reply.status, headers, body: '' };
  }
  let body = reply.body;
  if (body === undefined || body === null) body = '';
  else if (typeof body !== 'string') {
    body = JSON.stringify(body);
    headers['content-type'] ??= 'application/json';
  } else if (body !== '') {
    headers['content-type'] ??= 'text/plain; charset=utf-8';
  }
  headers['content-length'] = String(Buffer.byteLength(body));
  return { status: reply.status, headers, body: method === 'HEAD' ? '' : body };
}
