// Convenience facade wiring the store, command bus and balance projection together.
import { createCommandBus } from './commands.js';
import { BalanceProjection } from './projections.js';
import { EventStore } from './store.js';
import * as audit from './audit.js';

/**
 * @param {{ clock?: () => number }} options clock returns epoch milliseconds
 */
export function createLedger({ clock } = {}) {
  const store = new EventStore({ clock });
  const bus = createCommandBus({ store });
  const projection = new BalanceProjection().attach(store);

  const run = (type, fields, opts = {}) => bus.execute({ type, ...fields, ...opts });

  return {
    store,
    bus,
    projection,
    execute: (command) => bus.execute(command),

    openAccount: (accountId, owner, opts) => run('OpenAccount', { accountId, owner }, opts),
    deposit: (accountId, amount, opts) => run('Deposit', { accountId, amount }, opts),
    withdraw: (accountId, amount, opts) => run('Withdraw', { accountId, amount }, opts),
    transfer: (from, to, amount, opts) => run('Transfer', { from, to, amount }, opts),
    closeAccount: (accountId, opts) => run('CloseAccount', { accountId }, opts),
    placeHold: (accountId, holdId, amount, opts) => run('PlaceHold', { accountId, holdId, amount }, opts),
    captureHold: (accountId, holdId, amount, opts) => run('CaptureHold', { accountId, holdId, amount }, opts),
    releaseHold: (accountId, holdId, opts) => run('ReleaseHold', { accountId, holdId }, opts),
    holds: (accountId) => audit.activeHolds(store, accountId),

    account: (accountId) => projection.get(accountId),
    balance: (accountId) => projection.balance(accountId),
    accounts: (filter) => projection.all(filter),
    totals: () => projection.totals(),

    history: (accountId, range) => audit.accountHistory(store, accountId, range),
    statement: (accountId, range) => audit.statement(store, accountId, range),
    printStatement: (accountId, range) => audit.formatStatement(audit.statement(store, accountId, range)),
  };
}
