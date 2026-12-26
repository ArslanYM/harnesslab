// Snapshots let a gateway instance hand its warm cache to its replacement
// during a deploy. A snapshot is JSON text:
//
//   { "format": "response-cache", "version": 1, "savedAt": <ms>,
//     "entries": [ { "key", "value", "expiresAt", "tags" }, ... ] }
//
// Entries are written least recently used first so that re-inserting them in
// order reproduces the recency order. expiresAt values are absolute times on
// the cache clock (or null).

export const SNAPSHOT_FORMAT = 'response-cache';
export const SNAPSHOT_VERSION = 1;

export class SnapshotError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SnapshotError';
  }
}

export function snapshot(cache) {
  return JSON.stringify({
    format: SNAPSHOT_FORMAT,
    version: SNAPSHOT_VERSION,
    savedAt: cache.now(),
    entries: cache.records(),
  });
}

function parse(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot is not valid JSON');
  }
  if (!data || typeof data !== 'object' || data.format !== SNAPSHOT_FORMAT) {
    throw new SnapshotError('not a response-cache snapshot');
  }
  if (data.version !== SNAPSHOT_VERSION) {
    throw new SnapshotError(`unsupported snapshot version ${data.version}`);
  }
  if (!Number.isFinite(data.savedAt) || !Array.isArray(data.entries)) {
    throw new SnapshotError('malformed snapshot');
  }
  data.entries.forEach((e, i) => {
    const valid =
      e &&
      typeof e.key === 'string' &&
      e.key !== '' &&
      (e.expiresAt === null || Number.isFinite(e.expiresAt)) &&
      Array.isArray(e.tags);
    if (!valid) throw new SnapshotError(`malformed snapshot entry ${i}`);
  });
  return data;
}

// Loads the snapshot's entries into `cache` (which may already hold data;
// snapshot entries then win and become the most recently used). Returns the
// number of entries restored.
export function restore(cache, text) {
  const data = parse(text);
  const now = cache.now();
  let restored = 0;
  for (const entry of data.entries) {
    const expiresAt = entry.expiresAt === null ? null : now + (entry.expiresAt - data.savedAt);
    if (expiresAt !== null && expiresAt <= now) continue;
    cache.insertRecord({ key: entry.key, value: entry.value, expiresAt, tags: entry.tags });
    restored++;
  }
  return restored;
}

// Basic facts about a snapshot without restoring it.
export function inspectSnapshot(text) {
  const data = parse(text);
  const tags = new Set();
  for (const entry of data.entries) for (const tag of entry.tags) tags.add(tag);
  return {
    savedAt: data.savedAt,
    entries: data.entries.length,
    tags: [...tags].sort(),
  };
}
