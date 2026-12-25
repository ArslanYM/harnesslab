import { formatDate, addDays } from './dates.js';
import { formatMoney } from './money.js';

export function renderInvoice({ issued, termsDays, totalCents }) {
  const due = addDays(issued, termsDays);
  return `Issued ${formatDate(issued)} · Due ${formatDate(due)} · ${formatMoney(totalCents)}`;
}
