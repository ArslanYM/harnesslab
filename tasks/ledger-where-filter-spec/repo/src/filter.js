// Filter expressions for `--where` (see the task description for the specification).
// TODO: implement. src/pipeline.js and src/cli.js already use these exports.

export class FilterSyntaxError extends Error {}

/** Compile a filter expression into a predicate `(record) => boolean`. */
export function compileFilter(expression) {
  throw new Error('compileFilter is not implemented yet');
}

/** The distinct field names an expression refers to, in order of first appearance. */
export function fieldsOf(expression) {
  throw new Error('fieldsOf is not implemented yet');
}
