// Roman numeral conversion. Only canonical forms for 1..3999 are accepted.

const TOKENS = [
  ['M', 1000], ['CM', 900], ['D', 500], ['CD', 400],
  ['C', 100], ['XC', 90], ['L', 50], ['XL', 40],
  ['X', 10], ['IX', 9], ['V', 5], ['IV', 4], ['I', 1],
];

export function toRoman(n) {
  if (typeof n !== 'number' || !Number.isInteger(n)) {
    throw new TypeError('Expected an integer');
  }
  if (n < 1 || n > 3999) {
    throw new RangeError(`Out of range: ${n}`);
  }
  let rest = n;
  let out = '';
  for (const [sym, val] of TOKENS) {
    while (rest >= val) {
      out += sym;
      rest -= val;
    }
  }
  return out;
}

const CANONICAL = /^M{0,3}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/;

export function fromRoman(s) {
  if (typeof s !== 'string') {
    throw new TypeError('Expected a string');
  }
  if (s === '' || !CANONICAL.test(s)) {
    throw new RangeError(`Invalid Roman numeral: ${s}`);
  }
  let i = 0;
  let total = 0;
  for (const [sym, val] of TOKENS) {
    while (s.startsWith(sym, i)) {
      total += val;
      i += sym.length;
    }
  }
  return total;
}

export function isRoman(s) {
  try {
    fromRoman(s);
    return true;
  } catch {
    return false;
  }
}
