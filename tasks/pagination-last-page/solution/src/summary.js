// Footer text for paginated lists.

export function pageSummary(result) {
  if (result.items.length === 0) {
    return `Showing 0 of ${result.totalItems}`;
  }
  const first = (result.page - 1) * result.perPage + 1;
  const last = first + result.items.length - 1;
  return `Showing ${first}-${last} of ${result.totalItems}`;
}
