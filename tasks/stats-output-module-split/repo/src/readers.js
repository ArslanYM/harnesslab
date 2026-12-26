// Input readers: CSV (with header row) and JSON / JSON Lines. Numeric-looking CSV cells become numbers.

export class ReadError extends Error {
  constructor(message, line = null) {
    super(line === null ? message : `${message} (line ${line})`);
    this.name = 'ReadError';
    this.line = line;
  }
}

const NUMERIC = /^-?(\d+(\.\d+)?|\.\d+)([eE][+-]?\d+)?$/;

/** "12" -> 12, "" -> null, anything else stays a string. */
export function coerce(cell) {
  const text = cell.trim();
  if (text === '') return null;
  return NUMERIC.test(text) ? Number(text) : cell;
}

function splitCsvLine(line, lineNo, delimiter) {
  const fields = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        field += ch;
      }
    } else if (ch === '"' && field === '') {
      quoted = true;
    } else if (ch === delimiter) {
      fields.push(field);
      field = '';
    } else {
      field += ch;
    }
  }
  if (quoted) throw new ReadError('Unterminated quote', lineNo);
  fields.push(field);
  return fields;
}

/** Parse CSV text into rows (objects). Quoted fields may not span lines in this reader. */
export function readCsv(text, { delimiter = ',' } = {}) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  let header = null;
  const rows = [];
  lines.forEach((line, idx) => {
    if (line.trim() === '') return;
    const fields = splitCsvLine(line, idx + 1, delimiter);
    if (!header) {
      header = fields.map(f => f.trim());
      return;
    }
    if (fields.length !== header.length) {
      throw new ReadError(`Expected ${header.length} fields, got ${fields.length}`, idx + 1);
    }
    rows.push(Object.fromEntries(header.map((h, i) => [h, coerce(fields[i])])));
  });
  return rows;
}

/** Parse a JSON array of objects, or JSON Lines. */
export function readJson(text) {
  const body = text.trim();
  if (body === '') return [];
  if (body.startsWith('[')) {
    let data;
    try {
      data = JSON.parse(body);
    } catch (err) {
      throw new ReadError(`Invalid JSON: ${err.message}`);
    }
    if (!Array.isArray(data) || data.some(d => d === null || typeof d !== 'object' || Array.isArray(d))) {
      throw new ReadError('Expected an array of objects');
    }
    return data;
  }
  return body.split(/\r?\n/).flatMap((line, idx) => {
    if (line.trim() === '') return [];
    try {
      const obj = JSON.parse(line);
      if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('not an object');
      return [obj];
    } catch (err) {
      throw new ReadError(`Invalid JSON line: ${err.message}`, idx + 1);
    }
  });
}

export function readInput(text, { type = 'csv', delimiter = ',' } = {}) {
  if (type === 'json') return readJson(text);
  if (type === 'csv') return readCsv(text, { delimiter });
  throw new ReadError(`Unknown input type "${type}"`);
}
