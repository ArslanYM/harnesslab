// Minimal CSV parser used by the sales report.

function unquote(field) {
  if (field.startsWith('"') && field.endsWith('"')) {
    return field.slice(1, -1);
  }
  return field;
}

export function parseCSV(text) {
  return text
    .split('\n')
    .filter(line => line.length > 0)
    .map(line => line.split(',').map(unquote).filter(Boolean));
}
