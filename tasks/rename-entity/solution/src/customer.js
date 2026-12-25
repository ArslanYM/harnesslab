// @deprecated Use ./account.js instead. Kept so old imports keep working.
export {
  createAccount as createCustomer,
  accountDisplayName as customerDisplayName,
  findAccountByEmail as findCustomerByEmail,
  isAccountActive as isCustomerActive,
} from './account.js';
