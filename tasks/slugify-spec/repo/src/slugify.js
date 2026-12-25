// Turns a title into a URL slug.
export function slugify(text, options = {}) {
  return text.toLowerCase().replace(/\s+/g, '-');
}
