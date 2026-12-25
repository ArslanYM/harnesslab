// Column display metadata for the report UI (unrelated to parsing).
export const COLUMN_LABELS = {
  region: 'Region',
  rep: 'Sales rep',
  amount: 'Amount (USD)',
  note: 'Notes',
};

export function labelFor(column) {
  return COLUMN_LABELS[column] ?? column;
}
