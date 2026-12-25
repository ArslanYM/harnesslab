import { parseIPv4, formatIPv4 } from './ipv4.js';

const TWO32 = 2 ** 32;

function parseCidr(cidr) {
  if (typeof cidr !== 'string') throw new TypeError('CIDR must be a string');
  const m = /^([^/]*)\/(0|[1-9][0-9]?)$/.exec(cidr);
  if (!m || Number(m[2]) > 32) throw new SyntaxError(`Invalid CIDR: ${cidr}`);
  const base = parseIPv4(m[1]);
  const prefix = Number(m[2]);
  const size = 2 ** (32 - prefix);
  if (base % size !== 0) throw new RangeError(`CIDR has host bits set: ${cidr}`);
  return { start: base, end: base + size - 1 };
}

export function cidrContains(cidr, ip) {
  if (typeof ip !== 'string') throw new TypeError('IP must be a string');
  const { start, end } = parseCidr(cidr);
  const n = parseIPv4(ip);
  return n >= start && n <= end;
}

export function mergeCidrs(list) {
  const ranges = list.map(parseCidr).sort((a, b) => a.start - b.start);
  const merged = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r.start <= last.end + 1) last.end = Math.max(last.end, r.end);
    else merged.push({ ...r });
  }
  const out = [];
  for (const { start, end } of merged) {
    let cur = start;
    while (cur <= end) {
      let size = cur === 0 ? TWO32 : 2 ** Math.min(32, Math.log2(cur & -cur >>> 0 || TWO32));
      while (cur + size - 1 > end) size /= 2;
      out.push(`${formatIPv4(cur)}/${32 - Math.log2(size)}`);
      cur += size;
    }
  }
  return out;
}
