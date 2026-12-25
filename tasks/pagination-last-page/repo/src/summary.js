// Footer text for paginated lists.

export function pageSummary(result) {
  const first = (result.page - 1) * result.perPage + 1;
  const last = result.page * result.perPage;
  return `Showing ${first}-${last} of ${result.totalItems}`;
}
