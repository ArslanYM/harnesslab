// Pick the right reader for an input and return { headers, records }.
import { parseCsv } from './csv.js';
import { parseJsonRecords } from './json.js';

const JSON_EXTENSIONS = ['.json', '.jsonl', '.ndjson'];

/** Decide between 'csv' and 'json' from the file name, falling back to sniffing the content. */
export function detectFormat(path, text) {
  const lower = String(path ?? '').toLowerCase();
  if (JSON_EXTENSIONS.some(ext => lower.endsWith(ext))) return 'json';
  if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt')) return 'csv';
  const first = text.replace(/^\uFEFF/, '').trimStart()[0];
  return first === '[' || first === '{' ? 'json' : 'csv';
}

export function loadRecords(text, { path = null, format = 'auto', delimiter = ',' } = {}) {
  const resolved = format === 'auto' ? detectFormat(path, text) : format;
  if (resolved === 'json') return parseJsonRecords(text);
  const tsv = String(path ?? '').toLowerCase().endsWith('.tsv');
  return parseCsv(text, { delimiter: tsv && delimiter === ',' ? '\t' : delimiter });
}
