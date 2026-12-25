import { accountDisplayName, isAccountActive } from './account.js';
import { formatAmount } from './currency.js';

export function invoiceHeader(account, totalCents) {
  const status = isAccountActive(account) ? '' : ' [INACTIVE]';
  return `Bill to: ${accountDisplayName(account)}${status} · ${formatAmount(totalCents)}`;
}
