import { parseCSV } from './csv.js';

// Turn CSV text into an array of objects keyed by the header row.
export function parseRecords(text) {
  const [header, ...rows] = parseCSV(text);
  if (!header) return [];
  return rows.map(row => {
    const record = {};
    header.forEach((name, i) => {
      record[name] = row[i] ?? '';
    });
    return record;
  });
}

// Sum a numeric column across all records. Empty cells count as 0.
export function sumColumn(text, column) {
  return parseRecords(text).reduce((total, r) => {
    const value = r[column];
    return total + (value === '' || value === undefined ? 0 : Number(value));
  }, 0);
}
