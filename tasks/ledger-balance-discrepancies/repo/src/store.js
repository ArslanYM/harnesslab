// In-memory append-only event store with per-stream optimistic concurrency.
//
// Stored events look like:
//   { seq, streamId, version, type, data, meta, at }
// `seq` is a global, gap-free, 1-based position across all streams. `version` is the
// 1-based position inside the stream. `at` is an ISO timestamp from the injected clock.
// Stored events are deeply frozen; nothing outside the store can rewrite history.
import { ConcurrencyError, ValidationError } from './errors.js';
import { isKnownEventType } from './events.js';

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) deepFreeze(inner);
  }
  return value;
}

function cloneData(value) {
  return value === undefined ? undefined : structuredClone(value);
}

export class EventStore {
  #events = [];
  #streams = new Map();
  #listeners = new Set();
  #clock;

  /** @param {{ clock?: () => number }} options clock returns epoch milliseconds */
  constructor({ clock = () => Date.now() } = {}) {
    if (typeof clock !== 'function') {
      throw new ValidationError('clock must be a function', 'clock');
    }
    this.#clock = clock;
  }

  /** Global position of the newest event (0 when empty). */
  get lastSeq() {
    return this.#events.length;
  }

  /** Number of events in a stream (0 for a stream that does not exist yet). */
  streamVersion(streamId) {
    return this.#streams.get(streamId)?.length ?? 0;
  }

  hasStream(streamId) {
    return this.#streams.has(streamId);
  }

  streamIds() {
    return [...this.#streams.keys()].sort();
  }

  /**
   * Append events to one stream. `expectedVersion` (optional) must equal the current
   * stream version or a ConcurrencyError is thrown and nothing is written.
   */
  append(streamId, events, { expectedVersion } = {}) {
    return this.appendBatch([{ streamId, events, expectedVersion }]);
  }

  /**
   * Atomically append to several streams. Either every write succeeds or none does.
   * @param {Array<{ streamId: string, events: object[], expectedVersion?: number }>} writes
   * @returns stored events in append order
   */
  appendBatch(writes) {
    if (!Array.isArray(writes) || writes.length === 0) {
      throw new ValidationError('appendBatch needs at least one write', 'writes');
    }
    const seen = new Set();
    for (const write of writes) {
      if (typeof write.streamId !== 'string' || write.streamId === '') {
        throw new ValidationError('streamId must be a non-empty string', 'streamId');
      }
      if (seen.has(write.streamId)) {
        throw new ValidationError(`stream ${write.streamId} appears twice in one batch`, 'streamId');
      }
      seen.add(write.streamId);
      if (!Array.isArray(write.events) || write.events.length === 0) {
        throw new ValidationError(`no events to append to ${write.streamId}`, 'events');
      }
      for (const event of write.events) {
        if (!isKnownEventType(event.type)) {
          throw new ValidationError(`unknown event type: ${event.type}`, 'type');
        }
      }
      const actual = this.streamVersion(write.streamId);
      if (write.expectedVersion !== undefined && write.expectedVersion !== actual) {
        throw new ConcurrencyError(write.streamId, write.expectedVersion, actual);
      }
    }

    const at = new Date(this.#clock()).toISOString();
    const stored = [];
    for (const write of writes) {
      let version = this.streamVersion(write.streamId);
      for (const event of write.events) {
        version += 1;
        stored.push(deepFreeze({
          seq: this.#events.length + stored.length + 1,
          streamId: write.streamId,
          version,
          type: event.type,
          data: cloneData(event.data) ?? {},
          meta: cloneData(event.meta) ?? {},
          at,
        }));
      }
    }

    for (const event of stored) {
      this.#events.push(event);
      let stream = this.#streams.get(event.streamId);
      if (!stream) {
        stream = [];
        this.#streams.set(event.streamId, stream);
      }
      stream.push(event);
    }
    this.#notify(stored);
    return stored;
  }

  /** Events of one stream, optionally starting at a 1-based version. */
  readStream(streamId, { fromVersion = 1 } = {}) {
    const stream = this.#streams.get(streamId) ?? [];
    return stream.slice(Math.max(0, fromVersion - 1));
  }

  /** Events across all streams in global order, starting at a 1-based seq. */
  readAll({ fromSeq = 1, limit = Infinity } = {}) {
    const start = Math.max(0, fromSeq - 1);
    const end = limit === Infinity ? undefined : start + limit;
    return this.#events.slice(start, end);
  }

  /**
   * Register a listener called synchronously with the array of newly stored events
   * after every successful append. Returns an unsubscribe function.
   * A throwing listener does not roll back the append; the first error is rethrown
   * after every listener has been called.
   */
  subscribe(listener) {
    if (typeof listener !== 'function') {
      throw new ValidationError('listener must be a function', 'listener');
    }
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #notify(stored) {
    let firstError = null;
    for (const listener of [...this.#listeners]) {
      try {
        listener(stored);
      } catch (error) {
        firstError ??= error;
      }
    }
    if (firstError) throw firstError;
  }
}
