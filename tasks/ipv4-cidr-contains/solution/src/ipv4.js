// IPv4 helpers.

const PART = /^(0|[1-9][0-9]{0,2})$/;

export function parseIPv4(str) {
  if (typeof str !== 'string') throw new TypeError('IPv4 address must be a string');
  const parts = str.split('.');
  if (parts.length !== 4) throw new SyntaxError(`Invalid IPv4 address: ${str}`);
  let n = 0;
  for (const p of parts) {
    if (!PART.test(p) || Number(p) > 255) throw new SyntaxError(`Invalid IPv4 address: ${str}`);
    n = n * 256 + Number(p);
  }
  return n;
}

// Formats an unsigned 32-bit integer as a dotted quad.
export function formatIPv4(n) {
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}
