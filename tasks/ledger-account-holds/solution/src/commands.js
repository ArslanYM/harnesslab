// Command bus: validates commands, enforces invariants against the rehydrated account
// aggregate, appends events with optimistic concurrency, and makes commands
// idempotent when they carry an `idempotencyKey`.
//
// Idempotency rules:
//  - a command whose key was already used with an identical payload (property order
//    does not matter) is not executed again; the original result is returned with
//    `duplicate: true`;
//  - reusing a key with a different payload throws IdempotencyError;
//  - a command that fails is not remembered, so it may be retried with the same key.
import { IdempotencyError, ValidationError } from './errors.js';
import { assertActiveHold, assertCanClose, assertCanDebit, assertOpen, rehydrate } from './account.js';
import { EventTypes, createEvent } from './events.js';
import { positiveCents } from './money.js';

function requireString(command, field) {
  const value = command[field];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ValidationError(`${command.type}.${field} must be a non-empty string`, field);
  }
  return value;
}

function optionalString(command, field) {
  if (command[field] === undefined) return undefined;
  return requireString(command, field);
}

/** JSON with object keys sorted, so logically equal payloads compare equal. */
export function stableStringify(value) {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function fingerprint(command) {
  const { idempotencyKey, ...payload } = command;
  return stableStringify(payload);
}

function load(store, accountId) {
  return rehydrate(accountId, store.readStream(accountId));
}

function meta(command) {
  return command.actor ? { actor: command.actor } : {};
}

const handlers = {
  OpenAccount(store, command) {
    const accountId = requireString(command, 'accountId');
    const owner = requireString(command, 'owner');
    const state = load(store, accountId);
    if (state.exists) {
      throw new ValidationError(`account ${accountId} already exists`, 'accountId');
    }
    const events = store.append(accountId, [
      createEvent(EventTypes.ACCOUNT_OPENED, { accountId, owner }, meta(command)),
    ], { expectedVersion: state.version });
    return { accountId, events };
  },

  Deposit(store, command) {
    const accountId = requireString(command, 'accountId');
    const amount = positiveCents(command.amount);
    const reference = optionalString(command, 'reference');
    const state = load(store, accountId);
    assertOpen(state);
    const events = store.append(accountId, [
      createEvent(EventTypes.FUNDS_DEPOSITED, { accountId, amount, reference }, meta(command)),
    ], { expectedVersion: state.version });
    return { accountId, amount, events };
  },

  Withdraw(store, command) {
    const accountId = requireString(command, 'accountId');
    const amount = positiveCents(command.amount);
    const reference = optionalString(command, 'reference');
    const state = load(store, accountId);
    assertCanDebit(state, amount);
    const events = store.append(accountId, [
      createEvent(EventTypes.FUNDS_WITHDRAWN, { accountId, amount, reference }, meta(command)),
    ], { expectedVersion: state.version });
    return { accountId, amount, events };
  },

  Transfer(store, command) {
    const from = requireString(command, 'from');
    const to = requireString(command, 'to');
    const amount = positiveCents(command.amount);
    if (from === to) {
      throw new ValidationError('cannot transfer to the same account', 'to');
    }
    const transferId = optionalString(command, 'transferId') ?? `tr-${store.lastSeq + 1}`;
    const source = load(store, from);
    const target = load(store, to);
    assertCanDebit(source, amount);
    assertOpen(target);
    const events = store.appendBatch([
      {
        streamId: from,
        expectedVersion: source.version,
        events: [createEvent(EventTypes.TRANSFER_SENT, { accountId: from, transferId, to, amount }, meta(command))],
      },
      {
        streamId: to,
        expectedVersion: target.version,
        events: [createEvent(EventTypes.TRANSFER_RECEIVED, { accountId: to, transferId, from, amount }, meta(command))],
      },
    ]);
    return { transferId, amount, events };
  },

  PlaceHold(store, command) {
    const accountId = requireString(command, 'accountId');
    const holdId = requireString(command, 'holdId');
    const amount = positiveCents(command.amount);
    const state = load(store, accountId);
    assertOpen(state);
    if (Object.hasOwn(state.holds, holdId)) {
      throw new ValidationError(`hold ${holdId} already exists on account ${accountId}`, 'holdId');
    }
    assertCanDebit(state, amount);
    const events = store.append(accountId, [
      createEvent(EventTypes.HOLD_PLACED, { accountId, holdId, amount }, meta(command)),
    ], { expectedVersion: state.version });
    return { accountId, holdId, amount, events };
  },

  CaptureHold(store, command) {
    const accountId = requireString(command, 'accountId');
    const holdId = requireString(command, 'holdId');
    const state = load(store, accountId);
    assertOpen(state);
    const hold = assertActiveHold(state, holdId);
    const amount = command.amount === undefined ? hold.amount : positiveCents(command.amount);
    if (amount > hold.amount) {
      throw new ValidationError(`cannot capture ${amount} from hold ${holdId} of ${hold.amount}`, 'amount');
    }
    const released = hold.amount - amount;
    const events = store.append(accountId, [
      createEvent(EventTypes.HOLD_CAPTURED, { accountId, holdId, amount, released }, meta(command)),
    ], { expectedVersion: state.version });
    return { accountId, holdId, amount, released, events };
  },

  ReleaseHold(store, command) {
    const accountId = requireString(command, 'accountId');
    const holdId = requireString(command, 'holdId');
    const state = load(store, accountId);
    assertOpen(state);
    const hold = assertActiveHold(state, holdId);
    const events = store.append(accountId, [
      createEvent(EventTypes.HOLD_RELEASED, { accountId, holdId, amount: hold.amount }, meta(command)),
    ], { expectedVersion: state.version });
    return { accountId, holdId, amount: hold.amount, events };
  },

  CloseAccount(store, command) {
    const accountId = requireString(command, 'accountId');
    const state = load(store, accountId);
    assertCanClose(state);
    const events = store.append(accountId, [
      createEvent(EventTypes.ACCOUNT_CLOSED, { accountId }, meta(command)),
    ], { expectedVersion: state.version });
    return { accountId, events };
  },
};

export const COMMAND_TYPES = Object.freeze(Object.keys(handlers));

export function createCommandBus({ store, idempotencyStore = new Map() }) {
  if (!store) {
    throw new ValidationError('createCommandBus needs a store', 'store');
  }

  function execute(command) {
    if (command === null || typeof command !== 'object') {
      throw new ValidationError('command must be an object', 'command');
    }
    const handler = Object.hasOwn(handlers, command.type) ? handlers[command.type] : null;
    if (!handler) {
      throw new ValidationError(`unknown command type: ${command.type}`, 'type');
    }

    const key = command.idempotencyKey;
    if (key !== undefined) {
      if (typeof key !== 'string' || key === '') {
        throw new ValidationError('idempotencyKey must be a non-empty string', 'idempotencyKey');
      }
      const previous = idempotencyStore.get(key);
      if (previous) {
        if (previous.fingerprint !== fingerprint(command)) {
          throw new IdempotencyError(key);
        }
        return { ...previous.result, duplicate: true };
      }
    }

    const result = handler(store, command);
    if (key !== undefined) {
      idempotencyStore.set(key, { fingerprint: fingerprint(command), result });
    }
    return { ...result, duplicate: false };
  }

  return { execute, commandTypes: COMMAND_TYPES };
}
