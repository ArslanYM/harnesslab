// Human-readable durations for job config files, e.g. "1h30m".
import { UNIT_MS, UNIT_ORDER } from './units.js';

// A component: integer or decimal number, then a unit. "ms" must be tried
// before "m" so that "30ms" is not read as "30m" + "s".
const COMPONENT = /(\d+(?:\.\d+)?)(ms|d|h|m|s)\s*/y;

export function parseDuration(input) {
  if (typeof input !== 'string') {
    throw new TypeError('Duration must be a string');
  }
  const fail = () => {
    throw new SyntaxError(`Invalid duration: "${input}"`);
  };
  const text = input.trim();
  if (text === '') fail();

  let pos = 0;
  let lastRank = -1;
  let sawDecimal = false;
  let total = 0;
  while (pos < text.length) {
    if (sawDecimal) fail(); // a decimal component must be the last one
    COMPONENT.lastIndex = pos;
    const m = COMPONENT.exec(text);
    if (!m) fail();
    const [whole, num, unit] = m;
    const rank = UNIT_ORDER.indexOf(unit);
    if (rank <= lastRank) fail();
    lastRank = rank;
    if (num.includes('.')) sawDecimal = true;
    total += Number(num) * UNIT_MS[unit];
    pos += whole.length;
  }
  return Math.round(total);
}

export function formatDuration(ms) {
  if (typeof ms !== 'number' || !Number.isInteger(ms) || ms < 0) {
    throw new RangeError('Duration must be a non-negative integer');
  }
  if (ms === 0) return '0ms';
  let rest = ms;
  let out = '';
  for (const unit of UNIT_ORDER) {
    const count = Math.floor(rest / UNIT_MS[unit]);
    rest -= count * UNIT_MS[unit];
    if (count > 0) out += `${count}${unit}`;
  }
  return out;
}
