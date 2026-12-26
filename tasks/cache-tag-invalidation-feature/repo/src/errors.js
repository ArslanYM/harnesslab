export class StoreError extends Error {
  constructor(message, code = 'ESTORE') {
    super(message);
    this.name = 'StoreError';
    this.code = code;
  }
}

export class PersistError extends StoreError {
  constructor(message) {
    super(message, 'EPERSIST');
    this.name = 'PersistError';
  }
}

export function validateKey(key) {
  if (typeof key !== 'string' || key.length === 0) {
    throw new StoreError('key must be a non-empty string', 'EARG');
  }
}

// `null` means "never expires"; otherwise a positive integer number of ms.
export function validateTtl(ttl, name = 'ttl') {
  if (ttl === null) return;
  if (!Number.isInteger(ttl) || ttl <= 0) {
    throw new StoreError(`${name} must be a positive integer or null`, 'EARG');
  }
}
