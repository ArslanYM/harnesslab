// Read delimited text (CSV/TSV) into header names and row objects.

export class InputError extends Error {
  constructor(message, line) {
    super(line ? `${message} on line ${line}` : message);
    this.name = 'InputError';
    this.line = line ?? null;
  }
}

/** Tokenise delimited text into an array of string arrays. Handles quotes, "" escapes, LF and CRLF. */
export function splitRecords(text, delimiter = ',') {
  const out = [];
  let row = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let startLine = 1;
  let touched = false;

  const pushCell = () => {
    row.push(cell);
    cell = '';
  };
  const pushRow = () => {
    pushCell();
    if (touched) out.push(Object.assign(row, { line: startLine }));
    row = [];
    touched = false;
  };

  for (let i = text.startsWith('\uFEFF') ? 1 : 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        if (ch === '\n') line++;
        cell += ch;
      }
      continue;
    }
    if (ch === '"' && cell === '') {
      quoted = true;
      touched = true;
    } else if (ch === delimiter) {
      pushCell();
      touched = true;
    } else if (ch === '\r' && text[i + 1] === '\n') {
      // handled by the '\n' on the next iteration
    } else if (ch === '\n') {
      pushRow();
      line++;
      startLine = line;
    } else {
      cell += ch;
      touched = true;
    }
  }
  if (quoted) throw new InputError('Unterminated quoted field', startLine);
  if (touched || cell !== '') {
    touched = true;
    pushRow();
  }
  return out;
}

/**
 * Parse text with a header row. Returns { columns, rows } where rows are objects keyed by column.
 * Short rows are padded with ''; long rows are an error.
 */
export function readTable(text, { delimiter = ',' } = {}) {
  const records = splitRecords(text, delimiter);
  if (records.length === 0) return { columns: [], rows: [] };
  const [head, ...body] = records;
  const columns = head.map(h => h.trim());
  const dupes = columns.filter((c, i) => columns.indexOf(c) !== i);
  if (dupes.length) throw new InputError(`Duplicate column "${dupes[0]}"`, head.line);
  if (columns.some(c => c === '')) throw new InputError('Empty column name', head.line);

  const rows = body.map(rec => {
    if (rec.length > columns.length) {
      throw new InputError(`Expected ${columns.length} fields, got ${rec.length}`, rec.line);
    }
    const row = {};
    columns.forEach((c, i) => {
      row[c] = rec[i] ?? '';
    });
    return row;
  });
  return { columns, rows };
}
