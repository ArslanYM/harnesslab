// The error class shared by every output module.

export class OutputError extends Error {
  constructor(message, code = 'EOUTPUT') {
    super(message);
    this.name = 'OutputError';
    this.code = code;
  }
}
