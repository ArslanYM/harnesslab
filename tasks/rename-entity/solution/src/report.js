import { isAccountActive } from './account.js';

export function summarizeAccounts(accounts) {
  const active = accounts.filter(isAccountActive).length;
  const noun = accounts.length === 1 ? 'account' : 'accounts';
  return `${active} active of ${accounts.length} ${noun}`;
}
