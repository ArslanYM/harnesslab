const HTML_ESCAPES = [
  [/</g, '&lt;'],
  [/>/g, '&gt;'],
  [/"/g, '&quot;'],
  [/&/g, '&amp;'],
];

/** Escape text for use between HTML tags. */
export function escapeHtml(text) {
  let out = String(text);
  for (const [pattern, entity] of HTML_ESCAPES) {
    out = out.replace(pattern, entity);
  }
  return out;
}

/** Escape text for use inside a double-quoted HTML attribute. */
export function escapeAttr(text) {
  return escapeHtml(text).replace(/'/g, '&#39;');
}

const SAFE_SCHEMES = new Set(['http', 'https', 'mailto']);
const SCHEME_RE = /^([a-z][a-z0-9+.-]*):/i;

/**
 * Relative URLs and URLs whose scheme is http, https or mailto are safe.
 * Anything else (javascript:, data:, vbscript: ...) is not.
 */
export function isSafeUrl(url) {
  const match = SCHEME_RE.exec(String(url).trim());
  if (!match) return true;
  return SAFE_SCHEMES.has(match[1].toLowerCase());
}

/** Percent-encode the characters that must never appear raw in an href. */
export function encodeUrl(url) {
  return String(url).replace(/[\s"<>`\\]/g, (ch) => {
    const hex = ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0');
    return `%${hex}`;
  });
}

/** Turn a link destination into something safe to put in href="". */
export function sanitizeHref(url) {
  return isSafeUrl(url) ? encodeUrl(url) : '#';
}
