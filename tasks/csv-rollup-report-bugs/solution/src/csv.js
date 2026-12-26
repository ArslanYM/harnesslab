// A small RFC 4180-style CSV reader.
//
// - Fields may be wrapped in double quotes; inside quotes, "" is a literal quote and
//   delimiters and line breaks are part of the value.
// - The first record is the header row. Header names are trimmed.
// - Completely empty lines are skipped.
// - Records with fewer fields than the header are padded with ''.

export class CsvError extends Error {
  constructor(message, line) {
    super(`${message} (line ${line})`);
    this.name = 'CsvError';
    this.line = line;
  }
}

/**
 * Split CSV text into an array of records, each an array of raw string fields.
 * Every record also gets a non-enumerable `line` property (1-based line where it starts).
 */
export function parseCsvRows(text, { delimiter = ',' } = {}) {
  const records = [];
  let record = [];
  let field = '';
  let inQuotes = false;
  let wasQuoted = false;
  let wasQuotedRecord = false;
  let line = 1;
  let recordLine = 1;
  let quoteLine = 1;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; // skip a UTF-8 byte order mark

  const endField = () => {
    record.push(field);
    field = '';
    wasQuoted = false;
  };
  const endRecord = () => {
    endField();
    const blank = record.length === 1 && record[0] === '' && !wasQuotedRecord;
    if (!blank) {
      Object.defineProperty(record, 'line', { value: recordLine, enumerable: false });
      records.push(record);
    }
    record = [];
    wasQuotedRecord = false;
  };

  while (i < text.length) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        const next = text[i];
        const crlf = next === '\r' && text[i + 1] === '\n';
        if (next !== undefined && next !== delimiter && next !== '\n' && !crlf) {
          throw new CsvError('Unexpected character after closing quote', line);
        }
        continue;
      }
      if (ch === '\n') line++;
      field += ch;
      i++;
      continue;
    }

    if (ch === '"') {
      if (field !== '' || wasQuoted) throw new CsvError('Unexpected quote inside unquoted field', line);
      inQuotes = true;
      wasQuoted = true;
      wasQuotedRecord = true;
      quoteLine = line;
      i++;
      continue;
    }
    if (ch === delimiter) {
      endField();
      i++;
      continue;
    }
    if (ch === '\n' || (ch === '\r' && text[i + 1] === '\n')) {
      endRecord();
      line++;
      recordLine = line;
      i += ch === '\r' ? 2 : 1;
      continue;
    }
    field += ch;
    i++;
  }

  if (inQuotes) throw new CsvError('Unterminated quoted field', quoteLine);
  if (field !== '' || record.length > 0 || wasQuoted) endRecord();
  return records;
}

/**
 * Parse CSV text with a header row into { headers, records }, where every record is a
 * plain object keyed by header name with string values.
 */
export function parseCsv(text, { delimiter = ',' } = {}) {
  const rows = parseCsvRows(text, { delimiter });
  if (rows.length === 0) return { headers: [], records: [] };

  const headers = rows[0].map(h => h.trim());
  const seen = new Set();
  headers.forEach((h, idx) => {
    if (h === '') throw new CsvError(`Header ${idx + 1} is empty`, rows[0].line);
    if (seen.has(h)) throw new CsvError(`Duplicate header "${h}"`, rows[0].line);
    seen.add(h);
  });

  const records = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (row.length > headers.length) {
      throw new CsvError(`Expected ${headers.length} fields but found ${row.length}`, row.line);
    }
    const rec = {};
    headers.forEach((h, idx) => {
      rec[h] = idx < row.length ? row[idx] : '';
    });
    records.push(rec);
  }
  return { headers, records };
}
