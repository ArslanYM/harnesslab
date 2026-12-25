// Page through an in-memory list. Pages are 1-based.

function assertPositiveInt(value, name) {
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(`${name} must be a positive integer, got ${value}`);
  }
}

export function paginate(items, page, perPage) {
  assertPositiveInt(page, 'page');
  assertPositiveInt(perPage, 'perPage');
  const totalItems = items.length;
  const totalPages = Math.ceil(totalItems / perPage);
  const start = (page - 1) * perPage;
  const end = start + perPage;
  return {
    items: page > totalPages ? [] : items.slice(start, end),
    page,
    perPage,
    totalItems,
    totalPages,
    hasPrev: page > 1,
    hasNext: page < totalPages,
  };
}
