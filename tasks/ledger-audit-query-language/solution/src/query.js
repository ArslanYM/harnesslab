// Audit query language used by audit.searchEvents / audit.summarizeQuery and the
// ledger facade's search() / summarize().
//
//   type=FundsDeposited,FundsWithdrawn account!=acc-9 amount>=10 at<2026-02-01
//   ref="rent march" sort=-amount limit=20
//
// Terms are whitespace separated and ANDed. parseQuery() turns text into
//   { filters: [{ field, op, values }], sort: { field, direction }, limit }
// with values normalised (cents, epoch ms, integers, strings).
import { ValidationError } from './errors.js';
import { parseAmount } from './money.js';

export class QueryError extends ValidationError {
  constructor(message, position) {
    super(message, 'query');
    this.position = position;
  }
}

// Longest operators first so ">=" is not read as ">".
const OPERATORS = ['>=', '<=', '!=', '=', ':', '>', '<'];
const EQUALITY = ['=', '!='];
const ALL_OPS = ['=', '!=', '>', '>=', '<', '<='];
const MAX_LIMIT = 1000;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIMESTAMP_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{3}))?)?Z$/;
const DIGITS_RE = /^\d+$/;
const SORT_RE = /^(-?)(seq|at|amount)$/;

function parseString(raw) {
  return raw;
}

function parseAmountValue(raw, position) {
  try {
    return parseAmount(raw);
  } catch {
    throw new QueryError(`invalid amount "${raw}"`, position);
  }
}

function parseDateValue(raw, position) {
  const m = DATE_RE.exec(raw) ?? TIMESTAMP_RE.exec(raw);
  if (!m) throw new QueryError(`invalid date "${raw}"`, position);
  const [y, mo, d, h = 0, mi = 0, s = 0, ms = 0] = m.slice(1).map((part) => (part === undefined ? 0 : Number(part)));
  const time = Date.UTC(y, mo - 1, d, h, mi, s, ms);
  const check = new Date(time);
  const valid = check.getUTCFullYear() === y && check.getUTCMonth() === mo - 1 && check.getUTCDate() === d
    && check.getUTCHours() === h && check.getUTCMinutes() === mi && check.getUTCSeconds() === s;
  if (!valid) throw new QueryError(`invalid date "${raw}"`, position);
  return time;
}

function parseSeqValue(raw, position) {
  const n = Number(raw);
  if (!DIGITS_RE.test(raw) || !Number.isSafeInteger(n)) {
    throw new QueryError(`invalid seq "${raw}"`, position);
  }
  return n;
}

const FIELDS = {
  type: { ops: EQUALITY, list: true, parse: parseString, get: (e) => e.type },
  account: { ops: EQUALITY, list: true, parse: parseString, get: (e) => e.streamId },
  ref: { ops: EQUALITY, list: true, parse: parseString, get: (e) => e.data?.reference },
  amount: { ops: ALL_OPS, list: false, parse: parseAmountValue, get: (e) => e.data?.amount },
  at: { ops: ALL_OPS, list: false, parse: parseDateValue, get: (e) => Date.parse(e.at) },
  seq: { ops: ALL_OPS, list: false, parse: parseSeqValue, get: (e) => e.seq },
};

const SORT_KEYS = {
  seq: (e) => e.seq,
  at: (e) => Date.parse(e.at),
  amount: (e) => e.data?.amount,
};

const isSpace = (c) => /\s/.test(c);
const isLower = (c) => c >= 'a' && c <= 'z';

/** Lazily split text into raw terms: { field, op, raw, quoted, position }. */
function* tokenize(text) {
  const n = text.length;
  let i = 0;
  while (i < n) {
    if (isSpace(text[i])) {
      i += 1;
      continue;
    }
    const position = i;
    let j = i;
    while (j < n && isLower(text[j])) j += 1;
    const field = text.slice(i, j);
    if (field === '') throw new QueryError('expected field name', position);
    if (!Object.hasOwn(FIELDS, field) && field !== 'sort' && field !== 'limit') {
      throw new QueryError(`unknown field "${field}"`, position);
    }
    const written = OPERATORS.find((candidate) => text.startsWith(candidate, j));
    if (!written) throw new QueryError(`missing operator after "${field}"`, position);
    j += written.length;
    const op = written === ':' ? '=' : written;

    let raw = '';
    let quoted = false;
    if (text[j] === '"') {
      quoted = true;
      j += 1;
      for (;;) {
        if (j >= n) throw new QueryError('unterminated quoted value', position);
        const c = text[j];
        if (c === '\\') {
          if (j + 1 >= n) throw new QueryError('unterminated quoted value', position);
          const next = text[j + 1];
          if (next !== '"' && next !== '\\') {
            throw new QueryError(`invalid escape "\\${next}"`, position);
          }
          raw += next;
          j += 2;
          continue;
        }
        j += 1;
        if (c === '"') break;
        raw += c;
      }
      if (j < n && !isSpace(text[j])) {
        throw new QueryError('unexpected character after quoted value', position);
      }
    } else {
      const start = j;
      while (j < n && !isSpace(text[j])) {
        if (text[j] === '"') throw new QueryError('unexpected quote', position);
        j += 1;
      }
      raw = text.slice(start, j);
    }
    if (raw === '') throw new QueryError(`missing value for "${field}"`, position);
    i = j;
    yield { field, op, raw, quoted, position };
  }
}

function splitValues(term, allowList) {
  if (term.quoted || !term.raw.includes(',')) return [term.raw];
  if (!allowList) throw new QueryError(`"${term.field}" does not accept a list`, term.position);
  const items = term.raw.split(',');
  if (items.some((item) => item === '')) {
    throw new QueryError(`empty item in list for "${term.field}"`, term.position);
  }
  return items;
}

/** Parse query text into { filters, sort, limit }. Throws QueryError on bad input. */
export function parseQuery(text) {
  if (typeof text !== 'string') {
    throw new QueryError('query must be a string', 0);
  }
  const query = { filters: [], sort: { field: 'seq', direction: 'asc' }, limit: null };
  let sawSort = false;
  let sawLimit = false;

  for (const term of tokenize(text)) {
    const { field, op, position } = term;
    if (field === 'sort' || field === 'limit') {
      if (op !== '=') throw new QueryError(`operator "${op}" is not supported for "${field}"`, position);
      const [raw] = splitValues(term, false);
      if (field === 'sort') {
        if (sawSort) throw new QueryError('duplicate "sort"', position);
        sawSort = true;
        const m = SORT_RE.exec(raw);
        if (!m) throw new QueryError(`invalid sort field "${raw}"`, position);
        query.sort = { field: m[2], direction: m[1] ? 'desc' : 'asc' };
      } else {
        if (sawLimit) throw new QueryError('duplicate "limit"', position);
        sawLimit = true;
        const n = Number(raw);
        if (!DIGITS_RE.test(raw) || n < 1 || n > MAX_LIMIT) {
          throw new QueryError(`invalid limit "${raw}"`, position);
        }
        query.limit = n;
      }
      continue;
    }

    const spec = FIELDS[field];
    if (!spec.ops.includes(op)) {
      throw new QueryError(`operator "${op}" is not supported for "${field}"`, position);
    }
    const values = splitValues(term, spec.list).map((raw) => spec.parse(raw, position));
    query.filters.push({ field, op, values });
  }
  return query;
}

/** True when the event satisfies every filter of a parsed query (sort/limit ignored). */
export function matches(event, query) {
  for (const { field, op, values } of query.filters) {
    const actual = FIELDS[field].get(event);
    if (op === '!=') {
      if (actual !== undefined && values.includes(actual)) return false;
      continue;
    }
    if (actual === undefined) return false;
    const [expected] = values;
    let ok;
    switch (op) {
      case '=': ok = values.includes(actual); break;
      case '>': ok = actual > expected; break;
      case '>=': ok = actual >= expected; break;
      case '<': ok = actual < expected; break;
      case '<=': ok = actual <= expected; break;
      default: ok = false;
    }
    if (!ok) return false;
  }
  return true;
}

function comparator({ field, direction }) {
  const key = SORT_KEYS[field];
  const sign = direction === 'desc' ? -1 : 1;
  return (a, b) => {
    const ka = key(a);
    const kb = key(b);
    if (ka === undefined || kb === undefined) {
      if (ka === undefined && kb !== undefined) return 1;
      if (kb === undefined && ka !== undefined) return -1;
    } else if (ka !== kb) {
      return (ka - kb) * sign;
    }
    return a.seq - b.seq;
  };
}

/** Filter, sort and limit `events` with a query string. Returns a new array. */
export function runQuery(events, text) {
  const query = parseQuery(text);
  const result = events.filter((event) => matches(event, query)).sort(comparator(query.sort));
  return query.limit === null ? result : result.slice(0, query.limit);
}
