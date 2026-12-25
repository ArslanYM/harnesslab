// Customer records.

export function createCustomer({ id, name, email, createdAt }) {
  if (typeof name !== 'string' || name.trim() === '') {
    throw new Error('customer name is required');
  }
  return {
    id,
    name: name.trim(),
    email: String(email ?? '').toLowerCase(),
    active: true,
    createdAt,
  };
}

export function customerDisplayName(customer) {
  return customer.email ? `${customer.name} <${customer.email}>` : customer.name;
}

export function findCustomerByEmail(customers, email) {
  const needle = String(email).toLowerCase();
  return customers.find(c => c.email === needle) ?? null;
}

export function isCustomerActive(customer) {
  return customer.active === true;
}
