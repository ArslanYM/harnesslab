// Payment reminder email body.
import { formatLongDate, formatCurrency } from './format.js';

export function renderReminder({ name, dueDate, balanceCents }) {
  return `Hi ${name}, your balance of ${formatCurrency(balanceCents)} is due on ${formatLongDate(dueDate)}.`;
}
