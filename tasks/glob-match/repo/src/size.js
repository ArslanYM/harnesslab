// Human-readable file sizes for the CLI summary (unrelated to matching).
const UNITS = ['B', 'KB', 'MB', 'GB'];

export function formatSize(bytes) {
  let n = bytes;
  let u = 0;
  while (n >= 1024 && u < UNITS.length - 1) {
    n /= 1024;
    u++;
  }
  return u === 0 ? `${n} ${UNITS[u]}` : `${n.toFixed(1)} ${UNITS[u]}`;
}
