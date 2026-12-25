// Minimal event emitter.

export class EventEmitter {
  constructor() {
    this.listeners = new Map(); // event -> array of { fn, once }
  }

  #add(event, listener, once) {
    if (typeof listener !== 'function') throw new TypeError('listener must be a function');
    if (!this.listeners.has(event)) this.listeners.set(event, []);
    this.listeners.get(event).push({ fn: listener, once });
    return this;
  }

  on(event, listener) {
    return this.#add(event, listener, false);
  }

  once(event, listener) {
    return this.#add(event, listener, true);
  }

  off(event, listener) {
    const list = this.listeners.get(event);
    if (!list) return this;
    const rest = list.filter(entry => entry.fn !== listener);
    if (rest.length === 0) this.listeners.delete(event);
    else this.listeners.set(event, rest);
    return this;
  }

  listenerCount(event) {
    const list = this.listeners.get(event);
    return list ? list.length : 0;
  }

  emit(event, ...args) {
    const list = this.listeners.get(event);
    if (!list || list.length === 0) return false;
    const snapshot = list.slice();
    for (const entry of snapshot) {
      if (entry.once) this.#removeEntry(event, entry);
      entry.fn.apply(this, args);
    }
    return true;
  }

  #removeEntry(event, entry) {
    const list = this.listeners.get(event);
    if (!list) return;
    const i = list.indexOf(entry);
    if (i !== -1) list.splice(i, 1);
    if (list.length === 0) this.listeners.delete(event);
  }
}
