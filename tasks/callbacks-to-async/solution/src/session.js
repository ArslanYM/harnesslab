// Session persistence on top of the key/value store.

export async function saveSession(store, id, session) {
  await store.set(`session:${id}`, { ...session, id });
  return id;
}

export async function loadSession(store, id) {
  try {
    return await store.get(`session:${id}`);
  } catch {
    throw new Error(`Session not found: ${id}`);
  }
}
