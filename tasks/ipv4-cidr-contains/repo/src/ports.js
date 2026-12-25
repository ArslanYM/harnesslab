// Port range parsing for rules like "80", "8000-8080" (not part of address matching).
export function parsePortRange(spec) {
  const m = /^(\d+)(?:-(\d+))?$/.exec(spec);
  if (!m) throw new SyntaxError(`Invalid port range: ${spec}`);
  const lo = Number(m[1]);
  const hi = m[2] === undefined ? lo : Number(m[2]);
  if (lo < 1 || hi > 65535 || lo > hi) throw new RangeError(`Invalid port range: ${spec}`);
  return { lo, hi };
}
