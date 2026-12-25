import { customerDisplayName, isCustomerActive } from './customer.js';
import { formatAmount } from './currency.js';

export function invoiceHeader(customer, totalCents) {
  const status = isCustomerActive(customer) ? '' : ' [INACTIVE]';
  return `Bill to: ${customerDisplayName(customer)}${status} · ${formatAmount(totalCents)}`;
}
