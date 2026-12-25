import { parseCSV } from './csv.js';

// Turn CSV text into an array of objects keyed by the header row.
export function parseRecords(text) {
  const [header, ...rows] = parseCSV(text);
  if (!header) return [];
  return rows.map(row => {
    const record = {};
    header.forEach((name, i) => {
      record[name] = row[i];
    });
    return record;
  });
}

// Sum a numeric column across all records.
export function sumColumn(text, column) {
  return parseRecords(text).reduce((total, r) => total + Number(r[column]), 0);
}
