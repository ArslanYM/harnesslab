// Tiny in-memory table store used by the route handlers.
export function createDb() {
  const tables = new Map();
  let nextId = 1;
  return {
    insert(table, row) {
      if (!tables.has(table)) tables.set(table, []);
      const record = { id: nextId++, ...row };
      tables.get(table).push(record);
      return record;
    },
    all(table) {
      return [...(tables.get(table) ?? [])];
    },
  };
}
