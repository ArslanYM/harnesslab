// Session persistence on top of the key/value store.

export function saveSession(store, id, session, cb) {
  store.set(`session:${id}`, { ...session, id }, err => {
    if (err) return cb(err);
    cb(null, id);
  });
}

export function loadSession(store, id, cb) {
  store.get(`session:${id}`, (err, session) => {
    if (err) return cb(new Error(`Session not found: ${id}`));
    cb(null, session);
  });
}
