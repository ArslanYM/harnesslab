// Small string helpers shared by the docs generators.
export function slugify(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function truncate(text, max) {
  return text.length <= max ? text : text.slice(0, Math.max(0, max - 1)) + '…';
}
