// Small URL helpers used by the API client.

export function buildUrl(base, params = {}) {
  const parts = [];
  for (const key of Object.keys(params)) {
    const value = params[key];
    if (!value) continue;
    parts.push(`${key}=${String(value).replace(/ /g, '+')}`);
  }
  if (parts.length === 0) return base;
  return `${base}?${parts.join('&')}`;
}
