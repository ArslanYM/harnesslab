/**
 * Error raised for documents that cannot be parsed (unclosed fences,
 * nesting that exceeds the configured depth). `line` is 1-based.
 */
export class MarkdownError extends Error {
  constructor(message, line) {
    super(`${message} at line ${line}`);
    this.name = 'MarkdownError';
    this.line = line;
  }
}
