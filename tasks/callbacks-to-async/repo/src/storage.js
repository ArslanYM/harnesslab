// In-memory key/value store with a Node-style callback API.
// Values are stored as JSON copies, so callers can't mutate stored data.

function checkKey(key) {
  if (typeof key !== 'string' || key === '') {
    throw new TypeError('Key must be a non-empty string');
  }
}

export function createStore() {
  const data = new Map();

  return {
    get(key, cb) {
      try {
        checkKey(key);
      } catch (err) {
        return queueMicrotask(() => cb(err));
      }
      queueMicrotask(() => {
        if (!data.has(key)) return cb(new Error(`Key not found: ${key}`));
        cb(null, JSON.parse(data.get(key)));
      });
    },

    set(key, value, cb) {
      try {
        checkKey(key);
      } catch (err) {
        return queueMicrotask(() => cb(err));
      }
      queueMicrotask(() => {
        data.set(key, JSON.stringify(value));
        cb(null);
      });
    },

    remove(key, cb) {
      queueMicrotask(() => {
        if (!data.has(key)) return cb(new Error(`Key not found: ${key}`));
        data.delete(key);
        cb(null, true);
      });
    },

    list(prefix, cb) {
      queueMicrotask(() => {
        const keys = [...data.keys()].filter(k => k.startsWith(prefix)).sort();
        cb(null, keys);
      });
    },
  };
}
