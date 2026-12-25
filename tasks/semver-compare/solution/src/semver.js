// Semantic version comparison for the release tooling.

const NUM = '(0|[1-9][0-9]*)';
const IDENT = '[0-9A-Za-z-]+';
const VERSION_RE = new RegExp(
  `^${NUM}\\.${NUM}\\.${NUM}(?:-(${IDENT}(?:\\.${IDENT})*))?(?:\\+(${IDENT}(?:\\.${IDENT})*))?$`,
);

function parse(value) {
  const m = typeof value === 'string' ? VERSION_RE.exec(value) : null;
  if (!m) throw new TypeError(`Invalid version: ${String(value)}`);
  const pre = m[4] === undefined ? [] : m[4].split('.');
  for (const id of pre) {
    if (/^[0-9]+$/.test(id) && id.length > 1 && id[0] === '0') {
      throw new TypeError(`Invalid version: ${String(value)}`);
    }
  }
  return { core: [Number(m[1]), Number(m[2]), Number(m[3])], pre };
}

const sign = n => (n < 0 ? -1 : n > 0 ? 1 : 0);

function compareIdent(x, y) {
  const xn = /^[0-9]+$/.test(x);
  const yn = /^[0-9]+$/.test(y);
  if (xn && yn) return sign(Number(x) - Number(y));
  if (xn) return -1;
  if (yn) return 1;
  return x < y ? -1 : x > y ? 1 : 0;
}

function compareParsed(a, b) {
  for (let i = 0; i < 3; i++) {
    if (a.core[i] !== b.core[i]) return sign(a.core[i] - b.core[i]);
  }
  if (!a.pre.length && !b.pre.length) return 0;
  if (!a.pre.length) return 1;
  if (!b.pre.length) return -1;
  const n = Math.min(a.pre.length, b.pre.length);
  for (let i = 0; i < n; i++) {
    const c = compareIdent(a.pre[i], b.pre[i]);
    if (c !== 0) return c;
  }
  return sign(a.pre.length - b.pre.length);
}

export function compareSemver(a, b) {
  return compareParsed(parse(a), parse(b));
}

export function sortVersions(list) {
  const parsed = list.map(v => ({ v, p: parse(v) }));
  return parsed.sort((x, y) => compareParsed(x.p, y.p)).map(x => x.v);
}
