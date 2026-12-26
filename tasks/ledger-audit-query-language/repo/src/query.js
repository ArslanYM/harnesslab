// Audit query language used by audit.searchEvents / audit.summarizeQuery and the
// ledger facade's search() / summarize(). See the task description for the spec.

export class QueryError extends Error {}

export function parseQuery(text) {
  throw new Error('parseQuery is not implemented');
}

export function matches(event, query) {
  throw new Error('matches is not implemented');
}

export function runQuery(events, text) {
  throw new Error('runQuery is not implemented');
}
