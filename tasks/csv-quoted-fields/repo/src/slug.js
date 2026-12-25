// Builds URL-friendly file names for exported reports (unrelated to parsing).
export function slugify(title) {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function reportFileName(title, date) {
  return `${slugify(title)}-${date}.csv`;
}
