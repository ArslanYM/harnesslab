// Page through an in-memory list. Pages are 1-based.

export function paginate(items, page, perPage) {
  const totalItems = items.length;
  const totalPages = Math.floor(totalItems / perPage) + 1;
  const start = (page - 1) * perPage;
  const end = start + perPage - 1;
  return {
    items: items.slice(start, end),
    page,
    perPage,
    totalItems,
    totalPages,
    hasPrev: page > 1,
    hasNext: page < totalPages,
  };
}
