// ANSI colour helpers for terminal output. Not used by the logger yet.
const wrap = (code, s) => `\u001b[${code}m${s}\u001b[0m`;

export const red = s => wrap(31, s);
export const yellow = s => wrap(33, s);
export const dim = s => wrap(2, s);

export function stripAnsi(s) {
  return s.replace(/\u001b\[[0-9;]*m/g, '');
}
