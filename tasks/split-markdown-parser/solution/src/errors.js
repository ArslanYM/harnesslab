/** Error raised for unparseable documents; `line` is 1-based. */
export class MarkdownError extends Error {
  constructor(message, line) {
    super(`${message} at line ${line}`);
    this.name = 'MarkdownError';
    this.line = line;
  }
}

