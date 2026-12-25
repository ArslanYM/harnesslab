// IPv4 helpers.

export function parseIPv4(str) {
  const parts = str.split('.').map(Number);
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

// Formats an unsigned 32-bit integer as a dotted quad.
export function formatIPv4(n) {
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}
