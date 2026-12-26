// JSON input: either one JSON array of objects, or newline-delimited JSON (one object per line).

export class JsonInputError extends Error {
  constructor(message, line = null) {
    super(line === null ? message : `${message} (line ${line})`);
    this.name = 'JsonInputError';
    this.line = line;
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Nested objects and arrays are flattened to their JSON text so they can be grouped on. */
function normalizeValue(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'object') return JSON.stringify(value);
  return value;
}

function collect(objects) {
  const headers = [];
  const seen = new Set();
  const records = objects.map(obj => {
    const rec = {};
    for (const [key, value] of Object.entries(obj)) {
      if (!seen.has(key)) {
        seen.add(key);
        headers.push(key);
      }
      rec[key] = normalizeValue(value);
    }
    return rec;
  });
  return { headers, records };
}

function parseArray(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new JsonInputError(`Invalid JSON: ${err.message}`);
  }
  if (!Array.isArray(data)) throw new JsonInputError('Expected a JSON array of objects');
  data.forEach((item, idx) => {
    if (!isPlainObject(item)) throw new JsonInputError(`Array element ${idx} is not an object`);
  });
  return collect(data);
}

function parseLines(text) {
  const objects = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((raw, idx) => {
    const line = raw.trim();
    if (line === '') return;
    let value;
    try {
      value = JSON.parse(line);
    } catch (err) {
      throw new JsonInputError(`Invalid JSON: ${err.message}`, idx + 1);
    }
    if (!isPlainObject(value)) throw new JsonInputError('Expected a JSON object', idx + 1);
    objects.push(value);
  });
  return collect(objects);
}

/** Parse JSON input into { headers, records }; headers are keys in first-seen order. */
export function parseJsonRecords(text) {
  const trimmed = text.replace(/^\uFEFF/, '').trim();
  if (trimmed === '') return { headers: [], records: [] };
  return trimmed[0] === '[' ? parseArray(trimmed) : parseLines(trimmed);
}
