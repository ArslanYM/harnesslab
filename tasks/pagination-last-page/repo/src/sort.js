// Stable sort of records by a field (not related to paging).
export function sortBy(records, field) {
  return [...records].sort((a, b) => {
    if (a[field] < b[field]) return -1;
    if (a[field] > b[field]) return 1;
    return 0;
  });
}
