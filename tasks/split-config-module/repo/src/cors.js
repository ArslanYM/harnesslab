// CORS origin check. Unrelated to config loading; takes the list directly.
export function isOriginAllowed(origin, allowedOrigins) {
  if (allowedOrigins.includes('*')) return true;
  return allowedOrigins.includes(origin);
}
