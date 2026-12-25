// Account records (formerly "customer").

export function createAccount({ id, name, email, createdAt }) {
  if (typeof name !== 'string' || name.trim() === '') {
    throw new Error('account name is required');
  }
  return {
    id,
    name: name.trim(),
    email: String(email ?? '').toLowerCase(),
    active: true,
    createdAt,
  };
}

export function accountDisplayName(account) {
  return account.email ? `${account.name} <${account.email}>` : account.name;
}

export function findAccountByEmail(accounts, email) {
  const needle = String(email).toLowerCase();
  return accounts.find(a => a.email === needle) ?? null;
}

export function isAccountActive(account) {
  return account.active === true;
}
