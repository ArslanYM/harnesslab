// Account aggregate: current state is derived purely by folding the account's own
// stream. Command handlers rehydrate the state, check invariants with the guards
// below, and append new events with expectedVersion = state.version.
import { AccountClosedError, InsufficientFundsError, NotFoundError, ValidationError } from './errors.js';
import { EventTypes, signedAmount } from './events.js';

export function initialState(accountId) {
  return {
    accountId,
    exists: false,
    status: null, // 'open' | 'closed'
    owner: null,
    balance: 0,
    version: 0,
    openedAt: null,
    closedAt: null,
  };
}

/** Pure reducer: returns a new state with `event` applied. */
export function applyEvent(state, event) {
  const next = { ...state, version: event.version };
  switch (event.type) {
    case EventTypes.ACCOUNT_OPENED:
      next.exists = true;
      next.status = 'open';
      next.owner = event.data.owner;
      next.openedAt = event.at;
      break;
    case EventTypes.ACCOUNT_CLOSED:
      next.status = 'closed';
      next.closedAt = event.at;
      break;
    default:
      next.balance = state.balance + signedAmount(event);
  }
  return next;
}

/** Fold a stream into account state. */
export function rehydrate(accountId, events) {
  let state = initialState(accountId);
  for (const event of events) {
    if (event.streamId !== accountId) {
      throw new ValidationError(`event ${event.seq} belongs to ${event.streamId}, not ${accountId}`, 'streamId');
    }
    state = applyEvent(state, event);
  }
  return state;
}

/** Amount the account may still spend right now. */
export function availableToSpend(state) {
  return state.balance;
}

export function assertExists(state) {
  if (!state.exists) {
    throw new NotFoundError(`account ${state.accountId} not found`, state.accountId);
  }
}

export function assertOpen(state) {
  assertExists(state);
  if (state.status === 'closed') {
    throw new AccountClosedError(state.accountId);
  }
}

export function assertCanDebit(state, amount) {
  assertOpen(state);
  const available = availableToSpend(state);
  if (amount > available) {
    throw new InsufficientFundsError(state.accountId, amount, available);
  }
}

export function assertCanClose(state) {
  assertOpen(state);
  if (state.balance !== 0) {
    throw new ValidationError(`account ${state.accountId} has non-zero balance`, 'balance');
  }
}
