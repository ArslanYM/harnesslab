import { isCustomerActive } from './customer.js';

export function summarizeCustomers(customers) {
  const active = customers.filter(isCustomerActive).length;
  const noun = customers.length === 1 ? 'customer' : 'customers';
  return `${active} active of ${customers.length} ${noun}`;
}
