import { buildUrl } from './url.js';
import { API_BASE } from './config.js';

export function buildSearchUrl(term, page) {
  const params = { q: term };
  if (page) params.page = page;
  return buildUrl(`${API_BASE}/search`, params);
}

export function buildItemUrl(id) {
  return `${API_BASE}/items/${encodeURIComponent(id)}`;
}
