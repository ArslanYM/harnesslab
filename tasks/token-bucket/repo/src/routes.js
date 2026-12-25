export function routeKey(method, path) {
  return `${method.toUpperCase()} ${path}`;
}

export const defaultRoutes = {
  'GET /health': async () => ({ ok: true }),
  'POST /echo': async req => req.body,
};
