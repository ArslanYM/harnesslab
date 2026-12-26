// Error hierarchy for the ledger. Every error carries a stable machine-readable `code`
// so callers (HTTP layer, CLI) can map failures without parsing messages.

export class LedgerError extends Error {
  constructor(message, code, details = {}) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    Object.assign(this, details);
  }
}

/** Bad input: malformed amount, missing field, unknown command type... */
export class ValidationError extends LedgerError {
  constructor(message, field = null) {
    super(message, 'VALIDATION', { field });
  }
}

/** Referenced account (or other entity) does not exist. */
export class NotFoundError extends LedgerError {
  constructor(message, entityId = null) {
    super(message, 'NOT_FOUND', { entityId });
  }
}

/** Optimistic concurrency check failed when appending to a stream. */
export class ConcurrencyError extends LedgerError {
  constructor(streamId, expectedVersion, actualVersion) {
    super(
      `stream ${streamId} is at version ${actualVersion}, expected ${expectedVersion}`,
      'CONCURRENCY',
      { streamId, expectedVersion, actualVersion },
    );
  }
}

/** A debit would take the account below what it is allowed to spend. */
export class InsufficientFundsError extends LedgerError {
  constructor(accountId, requested, available) {
    super(
      `account ${accountId} has insufficient funds: requested ${requested}, available ${available}`,
      'INSUFFICIENT_FUNDS',
      { accountId, requested, available },
    );
  }
}

/** Command targets an account that has been closed. */
export class AccountClosedError extends LedgerError {
  constructor(accountId) {
    super(`account ${accountId} is closed`, 'ACCOUNT_CLOSED', { accountId });
  }
}

/** The same idempotency key was reused for a different command payload. */
export class IdempotencyError extends LedgerError {
  constructor(key) {
    super(`idempotency key ${key} was already used for a different command`, 'IDEMPOTENCY_CONFLICT', { key });
  }
}
