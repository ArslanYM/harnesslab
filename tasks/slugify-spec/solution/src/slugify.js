// Turns a title into a URL slug.
export function slugify(text, options = {}) {
  if (typeof text !== 'string') throw new TypeError('slugify expects a string');
  const { separator = '-', maxLength, fallback } = options;
  const normalized = text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ');
  const words = normalized.match(/[a-z0-9]+/g) ?? [];
  if (words.length === 0) return fallback !== undefined ? fallback : '';
  let slug = words.join(separator);
  if (maxLength !== undefined && slug.length > maxLength) {
    if (words[0].length > maxLength) return words[0].slice(0, maxLength);
    slug = words[0];
    for (const w of words.slice(1)) {
      const next = slug + separator + w;
      if (next.length > maxLength) break;
      slug = next;
    }
  }
  return slug;
}
