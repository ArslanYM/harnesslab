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
    held: 0,
    holds: {}, // holdId -> { amount, status: 'active' | 'captured' | 'released', placedAt, seq }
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
    case EventTypes.HOLD_PLACED:
      next.holds = {
        ...state.holds,
        [event.data.holdId]: { amount: event.data.amount, status: 'active', placedAt: event.at, seq: event.seq },
      };
      next.held = state.held + event.data.amount;
      break;
    case EventTypes.HOLD_CAPTURED:
    case EventTypes.HOLD_RELEASED: {
      const hold = state.holds[event.data.holdId];
      const status = event.type === EventTypes.HOLD_CAPTURED ? 'captured' : 'released';
      next.holds = { ...state.holds, [event.data.holdId]: { ...hold, status } };
      next.held = state.held - hold.amount;
      next.balance = state.balance + signedAmount(event);
      break;
    }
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
  return state.balance - state.held;
}

/** The hold with this id if it exists and is still active, otherwise null. */
export function activeHold(state, holdId) {
  const hold = state.holds[holdId];
  return hold && hold.status === 'active' ? hold : null;
}

export function assertActiveHold(state, holdId) {
  const hold = activeHold(state, holdId);
  if (!hold) {
    throw new NotFoundError(`hold ${holdId} not found on account ${state.accountId}`, holdId);
  }
  return hold;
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
  if (state.held > 0) {
    throw new ValidationError(`account ${state.accountId} has active holds`, 'holds');
  }
  if (state.balance !== 0) {
    throw new ValidationError(`account ${state.accountId} has non-zero balance`, 'balance');
  }
}
