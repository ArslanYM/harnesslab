// In-memory key/value store with a promise-based API.
// Values are stored as JSON copies, so callers can't mutate stored data.

function checkKey(key) {
  if (typeof key !== 'string' || key === '') {
    throw new TypeError('Key must be a non-empty string');
  }
}

export function createStore() {
  const data = new Map();

  return {
    async get(key) {
      checkKey(key);
      if (!data.has(key)) throw new Error(`Key not found: ${key}`);
      return JSON.parse(data.get(key));
    },

    async set(key, value) {
      checkKey(key);
      data.set(key, JSON.stringify(value));
    },

    async remove(key) {
      if (!data.has(key)) throw new Error(`Key not found: ${key}`);
      data.delete(key);
      return true;
    },

    async list(prefix) {
      return [...data.keys()].filter(k => k.startsWith(prefix)).sort();
    },
  };
}
