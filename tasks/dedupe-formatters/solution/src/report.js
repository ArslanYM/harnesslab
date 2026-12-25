// Monthly revenue report.
import { formatIsoDate, formatCurrency, formatPercent } from './format.js';

const money = cents => formatCurrency(cents, { negative: 'parens' });

export function renderReport({ from, to, revenueCents, previousCents }) {
  const change = previousCents === 0 ? 0 : (revenueCents - previousCents) / previousCents;
  return [
    `Revenue ${formatIsoDate(from)} to ${formatIsoDate(to)}`,
    `This period: ${money(revenueCents)}`,
    `Previous: ${money(previousCents)}`,
    `Change: ${formatPercent(change)}`,
  ].join('\n');
}
