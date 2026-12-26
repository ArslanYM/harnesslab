// Audit queries answered directly from the event log (never from projections), so
// they can be used to cross-check the read models.
import { NotFoundError, ValidationError } from './errors.js';
import { EventTypes, describeEvent, signedAmount } from './events.js';
import { formatCents, sumCents } from './money.js';
import { matches, parseQuery, runQuery } from './query.js';

function toTime(value, field) {
  if (value === undefined || value === null) return null;
  const time = value instanceof Date ? value.getTime() : Date.parse(value);
  if (Number.isNaN(time)) {
    throw new ValidationError(`${field} is not a valid date: ${value}`, field);
  }
  return time;
}

function inRange(event, fromTime, toTime_) {
  const t = Date.parse(event.at);
  if (fromTime !== null && t < fromTime) return false;
  if (toTime_ !== null && t >= toTime_) return false;
  return true;
}

function entryKind(event) {
  switch (event.type) {
    case EventTypes.FUNDS_DEPOSITED: return 'deposit';
    case EventTypes.FUNDS_WITHDRAWN: return 'withdrawal';
    case EventTypes.TRANSFER_SENT: return 'transfer-out';
    case EventTypes.TRANSFER_RECEIVED: return 'transfer-in';
    default: return null;
  }
}

/**
 * Money movements of one account with a running balance.
 * `from` is inclusive and `to` exclusive (ISO strings or Dates). `openingBalance` is the
 * balance just before the first event in range, so that
 * openingBalance + sum(entries.amount) === closingBalance.
 */
export function accountHistory(store, accountId, { from, to } = {}) {
  const events = store.readStream(accountId);
  if (events.length === 0) {
    throw new NotFoundError(`account ${accountId} not found`, accountId);
  }
  const fromTime = toTime(from, 'from');
  const endTime = toTime(to, 'to');
  if (fromTime !== null && endTime !== null && endTime < fromTime) {
    throw new ValidationError('to must not be before from', 'to');
  }

  let running = 0;
  let openingBalance = 0;
  const entries = [];
  for (const event of events) {
    const delta = signedAmount(event);
    const t = Date.parse(event.at);
    if (fromTime !== null && t < fromTime) {
      running += delta;
      openingBalance = running;
      continue;
    }
    if (!inRange(event, fromTime, endTime)) break;
    const kind = entryKind(event);
    if (kind === null) continue;
    running += delta;
    entries.push({
      seq: event.seq,
      at: event.at,
      kind,
      description: describeEvent(event),
      amount: delta,
      balance: running,
    });
  }
  return { accountId, openingBalance, closingBalance: running, entries };
}

/** accountHistory plus credit/debit totals. */
export function statement(store, accountId, options = {}) {
  const history = accountHistory(store, accountId, options);
  const credits = sumCents(history.entries.filter((e) => e.amount > 0).map((e) => e.amount));
  const debits = sumCents(history.entries.filter((e) => e.amount < 0).map((e) => -e.amount));
  return { ...history, totals: { credits, debits, net: credits - debits } };
}

const KIND_LABELS = {
  deposit: 'DEPOSIT',
  withdrawal: 'WITHDRAWAL',
  'transfer-out': 'TRANSFER OUT',
  'transfer-in': 'TRANSFER IN',
};

/**
 * Render a statement as fixed-width text, one line per entry:
 *   2026-01-05  DEPOSIT       +10.00      10.00  Deposit (salary)
 */
export function formatStatement(st) {
  const lines = [`Statement for ${st.accountId}`, `Opening balance: ${formatCents(st.openingBalance, { grouping: true })}`];
  for (const entry of st.entries) {
    const label = KIND_LABELS[entry.kind] ?? entry.kind.toUpperCase();
    lines.push([
      entry.at.slice(0, 10),
      label.padEnd(12),
      formatCents(entry.amount, { grouping: true, sign: true }).padStart(10),
      formatCents(entry.balance, { grouping: true }).padStart(10),
      entry.description,
    ].join('  '));
  }
  lines.push(`Closing balance: ${formatCents(st.closingBalance, { grouping: true })}`);
  if (st.totals) {
    lines.push(`Credits: ${formatCents(st.totals.credits, { grouping: true })}  Debits: ${formatCents(st.totals.debits, { grouping: true })}`);
  }
  return lines.join('\n');
}

/** Money movements (across all accounts) whose absolute amount is >= minAmount cents. */
export function largeMovements(store, { minAmount }) {
  if (!Number.isSafeInteger(minAmount) || minAmount <= 0) {
    throw new ValidationError('minAmount must be a positive integer number of cents', 'minAmount');
  }
  return store.readAll()
    .filter((event) => Math.abs(signedAmount(event)) >= minAmount)
    .map((event) => ({
      seq: event.seq,
      at: event.at,
      accountId: event.streamId,
      type: event.type,
      amount: signedAmount(event),
    }))
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount) || a.seq - b.seq);
}

/** Every event that mentions a transfer id, in log order (both legs of a transfer). */
export function transferTrail(store, transferId) {
  const legs = store.readAll().filter((event) => event.data.transferId === transferId);
  if (legs.length === 0) {
    throw new NotFoundError(`transfer ${transferId} not found`, transferId);
  }
  return legs;
}

/** Totals per owner computed from the log: { [owner]: { accounts, credits, debits } }. */
export function activityByOwner(store) {
  const ownerOf = new Map();
  const result = {};
  for (const event of store.readAll()) {
    if (event.type === EventTypes.ACCOUNT_OPENED) {
      ownerOf.set(event.streamId, event.data.owner);
      result[event.data.owner] ??= { accounts: 0, credits: 0, debits: 0 };
      result[event.data.owner].accounts += 1;
      continue;
    }
    const owner = ownerOf.get(event.streamId);
    const delta = signedAmount(event);
    if (owner === undefined || delta === 0) continue;
    if (delta > 0) result[owner].credits += delta;
    else result[owner].debits += -delta;
  }
  return result;
}

/** Events matching an audit query string (see src/query.js), sorted and limited by the query. */
export function searchEvents(store, text) {
  return runQuery(store.readAll(), text);
}

/**
 * Count and net signed amount of the events matching the query's filters, plus the
 * list of distinct accounts involved. sort/limit terms are ignored here.
 */
export function summarizeQuery(store, text) {
  const query = parseQuery(text);
  const accounts = new Set();
  let count = 0;
  let net = 0;
  for (const event of store.readAll()) {
    if (!matches(event, query)) continue;
    count += 1;
    net += signedAmount(event);
    accounts.add(event.streamId);
  }
  return { count, net, accounts: [...accounts].sort() };
}
