import { buildUrl } from './url.js';
import { API_BASE } from './config.js';

export function buildSearchUrl(term, page) {
  return buildUrl(`${API_BASE}/search`, { q: term, page });
}

export function buildItemUrl(id) {
  return `${API_BASE}/items/${encodeURIComponent(id)}`;
}
