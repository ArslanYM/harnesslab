// Read model: current balance and status of every account, maintained incrementally
// from the global event log. A projection remembers the last global seq it applied
// and silently ignores events at or below it, so feeding it the same event twice is
// harmless. It can be snapshotted and restored, then caught up from the store.
import { ValidationError } from './errors.js';
import { EventTypes, signedAmount } from './events.js';
import { sumCents } from './money.js';

function emptyAccount(accountId) {
  return {
    accountId,
    owner: null,
    status: 'open',
    balance: 0,
    held: 0,
    credits: 0,
    debits: 0,
    movements: 0,
    openedAt: null,
    lastActivityAt: null,
  };
}

function copyAccount(account) {
  return { ...account };
}

function publicView(account) {
  return { ...account, available: account.balance - account.held };
}

export class BalanceProjection {
  #accounts = new Map();
  #lastSeq = 0;
  #unsubscribe = null;

  get lastSeq() {
    return this.#lastSeq;
  }

  /** Apply one stored event. Events must arrive in global seq order. */
  apply(event) {
    if (event.seq <= this.#lastSeq) return false;
    if (event.seq !== this.#lastSeq + 1) {
      throw new ValidationError(`projection expected seq ${this.#lastSeq + 1} but got ${event.seq}`, 'seq');
    }
    const accountId = event.streamId;
    let account = this.#accounts.get(accountId);

    switch (event.type) {
      case EventTypes.ACCOUNT_OPENED:
        account = emptyAccount(accountId);
        account.owner = event.data.owner;
        account.openedAt = event.at;
        account.lastActivityAt = event.at;
        this.#accounts.set(accountId, account);
        break;
      case EventTypes.ACCOUNT_CLOSED:
        if (account) {
          account.status = 'closed';
          account.lastActivityAt = event.at;
        }
        break;
      case EventTypes.HOLD_PLACED:
        if (account) {
          account.held += event.data.amount;
          account.lastActivityAt = event.at;
        }
        break;
      case EventTypes.HOLD_RELEASED:
        if (account) {
          account.held -= event.data.amount;
          account.lastActivityAt = event.at;
        }
        break;
      default: {
        const delta = signedAmount(event);
        if (account && event.type === EventTypes.HOLD_CAPTURED) {
          account.held -= event.data.amount + event.data.released;
        }
        if (account && delta !== 0) {
          account.balance += delta;
          if (delta > 0) account.credits += delta;
          else account.debits += -delta;
          account.movements += 1;
          account.lastActivityAt = event.at;
        }
      }
    }
    this.#lastSeq = event.seq;
    return true;
  }

  applyAll(events) {
    let applied = 0;
    for (const event of events) {
      if (this.apply(event)) applied += 1;
    }
    return applied;
  }

  /** Read and apply every event the projection has not seen yet. */
  catchUp(store) {
    return this.applyAll(store.readAll({ fromSeq: this.#lastSeq + 1 }));
  }

  /** Catch up, then keep the projection live by subscribing to new appends. */
  attach(store) {
    this.detach();
    this.catchUp(store);
    this.#unsubscribe = store.subscribe((events) => this.applyAll(events));
    return this;
  }

  detach() {
    if (this.#unsubscribe) {
      this.#unsubscribe();
      this.#unsubscribe = null;
    }
  }

  /** Copy of one account's read model, or null if unknown. */
  get(accountId) {
    const account = this.#accounts.get(accountId);
    return account ? publicView(account) : null;
  }

  balance(accountId) {
    return this.#accounts.get(accountId)?.balance ?? null;
  }

  /** All accounts sorted by id; pass { status } to filter. */
  all({ status } = {}) {
    return [...this.#accounts.values()]
      .filter((a) => status === undefined || a.status === status)
      .sort((a, b) => a.accountId.localeCompare(b.accountId))
      .map(publicView);
  }

  byOwner(owner) {
    return this.all().filter((a) => a.owner === owner);
  }

  totals() {
    const accounts = [...this.#accounts.values()];
    return {
      accounts: accounts.length,
      open: accounts.filter((a) => a.status === 'open').length,
      balance: sumCents(accounts.map((a) => a.balance)),
      held: sumCents(accounts.map((a) => a.held)),
    };
  }

  /** Plain, independent copy of the projection state. */
  snapshot() {
    const accounts = {};
    for (const [id, account] of this.#accounts) accounts[id] = copyAccount(account);
    return { seq: this.#lastSeq, accounts };
  }

  static fromSnapshot(snapshot) {
    if (!snapshot || !Number.isInteger(snapshot.seq) || snapshot.seq < 0) {
      throw new ValidationError('invalid projection snapshot', 'snapshot');
    }
    const projection = new BalanceProjection();
    for (const [id, account] of Object.entries(snapshot.accounts ?? {})) {
      projection.#accounts.set(id, copyAccount(account));
    }
    projection.#lastSeq = snapshot.seq;
    return projection;
  }
}
