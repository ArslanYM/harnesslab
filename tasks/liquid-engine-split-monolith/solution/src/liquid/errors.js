export function lineColumn(source, offset) {
  const end = Math.max(0, Math.min(offset, source.length));
  let line = 1;
  let column = 1;
  for (let i = 0; i < end; i++) {
    if (source[i] === '\n') {
      line++;
      column = 1;
    } else {
      column++;
    }
  }
  return { line, column };
}

export class LiquidError extends Error {
  constructor(reason, source, offset) {
    const { line, column } = lineColumn(source, offset);
    super(`${reason} (line ${line}, column ${column})`);
    this.name = 'LiquidError';
    this.reason = reason;
    this.offset = offset;
    this.line = line;
    this.column = column;
  }
}

export class LiquidSyntaxError extends LiquidError {
  constructor(reason, source, offset) {
    super(reason, source, offset);
    this.name = 'LiquidSyntaxError';
  }
}

export class LiquidRenderError extends LiquidError {
  constructor(reason, source, offset) {
    super(reason, source, offset);
    this.name = 'LiquidRenderError';
  }
}

