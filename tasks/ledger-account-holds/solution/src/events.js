// Event catalogue. Each account has its own stream (stream id === account id) and every
// event's data carries the `accountId` of the stream it belongs to. A transfer therefore
// produces two events: TransferSent on the source stream and TransferReceived on the
// destination stream, appended atomically.
import { ValidationError } from './errors.js';

export const EventTypes = Object.freeze({
  ACCOUNT_OPENED: 'AccountOpened',
  FUNDS_DEPOSITED: 'FundsDeposited',
  FUNDS_WITHDRAWN: 'FundsWithdrawn',
  TRANSFER_SENT: 'TransferSent',
  TRANSFER_RECEIVED: 'TransferReceived',
  ACCOUNT_CLOSED: 'AccountClosed',
  HOLD_PLACED: 'HoldPlaced',
  HOLD_CAPTURED: 'HoldCaptured',
  HOLD_RELEASED: 'HoldReleased',
});

// Field kinds: 'string' (non-empty), 'cents' (positive safe integer), 'cents0'
// (non-negative safe integer); a trailing '?'
// marks the field optional.
const SCHEMAS = {
  [EventTypes.ACCOUNT_OPENED]: { accountId: 'string', owner: 'string' },
  [EventTypes.FUNDS_DEPOSITED]: { accountId: 'string', amount: 'cents', reference: 'string?' },
  [EventTypes.FUNDS_WITHDRAWN]: { accountId: 'string', amount: 'cents', reference: 'string?' },
  [EventTypes.TRANSFER_SENT]: { accountId: 'string', transferId: 'string', to: 'string', amount: 'cents' },
  [EventTypes.TRANSFER_RECEIVED]: { accountId: 'string', transferId: 'string', from: 'string', amount: 'cents' },
  [EventTypes.ACCOUNT_CLOSED]: { accountId: 'string' },
  [EventTypes.HOLD_PLACED]: { accountId: 'string', holdId: 'string', amount: 'cents' },
  [EventTypes.HOLD_CAPTURED]: { accountId: 'string', holdId: 'string', amount: 'cents', released: 'cents0' },
  [EventTypes.HOLD_RELEASED]: { accountId: 'string', holdId: 'string', amount: 'cents' },
};

export function isKnownEventType(type) {
  return Object.hasOwn(SCHEMAS, type);
}

function checkField(type, name, kind, value) {
  const optional = kind.endsWith('?');
  const base = optional ? kind.slice(0, -1) : kind;
  if (value === undefined) {
    if (optional) return;
    throw new ValidationError(`${type}.${name} is required`, name);
  }
  if (base === 'string' && (typeof value !== 'string' || value.length === 0)) {
    throw new ValidationError(`${type}.${name} must be a non-empty string`, name);
  }
  if (base === 'cents' && !(Number.isSafeInteger(value) && value > 0)) {
    throw new ValidationError(`${type}.${name} must be a positive integer number of cents`, name);
  }
  if (base === 'cents0' && !(Number.isSafeInteger(value) && value >= 0)) {
    throw new ValidationError(`${type}.${name} must be a non-negative integer number of cents`, name);
  }
}

/** Throw a ValidationError unless `data` matches the schema of `type` exactly. */
export function validateEventData(type, data) {
  const schema = SCHEMAS[type];
  if (!schema) {
    throw new ValidationError(`unknown event type: ${type}`, 'type');
  }
  if (data === null || typeof data !== 'object') {
    throw new ValidationError(`${type} data must be an object`, 'data');
  }
  for (const [name, kind] of Object.entries(schema)) {
    checkField(type, name, kind, data[name]);
  }
  for (const name of Object.keys(data)) {
    if (!Object.hasOwn(schema, name)) {
      throw new ValidationError(`${type} has unexpected field ${name}`, name);
    }
  }
}

/** Build an (unstored) event. The store adds seq, version, streamId and timestamp. */
export function createEvent(type, data, meta = {}) {
  const clean = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));
  validateEventData(type, clean);
  return { type, data: clean, meta: { ...meta } };
}

/**
 * The effect of an event on the balance of the account whose stream it is in:
 * positive for credits, negative for debits, 0 for events that do not move money.
 */
export function signedAmount(event) {
  switch (event.type) {
    case EventTypes.FUNDS_DEPOSITED:
    case EventTypes.TRANSFER_RECEIVED:
      return event.data.amount;
    case EventTypes.FUNDS_WITHDRAWN:
    case EventTypes.TRANSFER_SENT:
    case EventTypes.HOLD_CAPTURED:
      return -event.data.amount;
    default:
      return 0;
  }
}

/** True for events that change an account balance. */
export function movesMoney(event) {
  return signedAmount(event) !== 0;
}

/** Short human-readable description used in statements and audit output. */
export function describeEvent(event) {
  const { data } = event;
  switch (event.type) {
    case EventTypes.ACCOUNT_OPENED:
      return `Account opened for ${data.owner}`;
    case EventTypes.FUNDS_DEPOSITED:
      return data.reference ? `Deposit (${data.reference})` : 'Deposit';
    case EventTypes.FUNDS_WITHDRAWN:
      return data.reference ? `Withdrawal (${data.reference})` : 'Withdrawal';
    case EventTypes.TRANSFER_SENT:
      return `Transfer ${data.transferId} to ${data.to}`;
    case EventTypes.TRANSFER_RECEIVED:
      return `Transfer ${data.transferId} from ${data.from}`;
    case EventTypes.ACCOUNT_CLOSED:
      return 'Account closed';
    case EventTypes.HOLD_PLACED:
      return `Hold ${data.holdId} placed`;
    case EventTypes.HOLD_CAPTURED:
      return `Hold ${data.holdId} captured`;
    case EventTypes.HOLD_RELEASED:
      return `Hold ${data.holdId} released`;
    default:
      return event.type;
  }
}
