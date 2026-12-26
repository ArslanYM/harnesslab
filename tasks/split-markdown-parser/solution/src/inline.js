/**
 * Inline parser: paragraph / heading text -> inline nodes.
 */

const ESCAPABLE = new Set('\\`*_[]()#+-.!<>~|');
const LINK_RE = /^\[([^\]]*)\]\(([^()\s]*)(?:\s+"([^"]*)")?\)/;

function isSpace(ch) {
  return ch === undefined || ch === ' ' || ch === '\t' || ch === '\n';
}

/**
 * Find the closing `delim` for an opener that ends at `from`. The closer
 * must not be preceded by whitespace and the content must not be empty.
 */
function findCloser(text, delim, from) {
  let k = text.indexOf(delim, from + 1);
  while (k !== -1) {
    if (!isSpace(text[k - 1]) && text[k - 1] !== '\\') return k;
    k = text.indexOf(delim, k + 1);
  }
  return -1;
}

/**
 * Inline nodes: text, code, em, strong, link { href, title, children },
 * break. Adjacent text is merged. Links are not allowed inside links.
 */
export function parseInline(text, allowLinks = true) {
  const nodes = [];
  let buf = '';
  const flush = () => {
    if (buf) nodes.push({ type: 'text', value: buf });
    buf = '';
  };
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\' && i + 1 < text.length) {
      const next = text[i + 1];
      if (next === '\n') {
        flush();
        nodes.push({ type: 'break' });
        i += 2;
        continue;
      }
      if (ESCAPABLE.has(next)) {
        buf += next;
        i += 2;
        continue;
      }
    }
    if (ch === ' ' && text.startsWith('  \n', i)) {
      flush();
      nodes.push({ type: 'break' });
      i += 3;
      continue;
    }
    if (ch === '`') {
      const close = text.indexOf('`', i + 1);
      if (close > i + 1) {
        flush();
        nodes.push({ type: 'code', value: text.slice(i + 1, close) });
        i = close + 1;
        continue;
      }
    }
    if (ch === '[' && allowLinks) {
      const m = LINK_RE.exec(text.slice(i));
      if (m) {
        flush();
        nodes.push({
          type: 'link',
          href: m[2],
          title: m[3] ?? null,
          children: parseInline(m[1], false),
        });
        i += m[0].length;
        continue;
      }
    }
    if (ch === '*' || ch === '_') {
      const delim = text[i + 1] === ch ? ch + ch : ch;
      const contentStart = i + delim.length;
      if (!isSpace(text[contentStart])) {
        const close = findCloser(text, delim, contentStart - 1);
        if (close > contentStart) {
          flush();
          nodes.push({
            type: delim.length === 2 ? 'strong' : 'em',
            children: parseInline(text.slice(contentStart, close), allowLinks),
          });
          i = close + delim.length;
          continue;
        }
      }
      buf += delim;
      i += delim.length;
      continue;
    }
    buf += ch;
    i++;
  }
  flush();
  return nodes;
}

