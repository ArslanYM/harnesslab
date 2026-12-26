import { MarkdownError } from './errors.js';

/**
 * Block lexer: source text -> line tokens.
 */

const HEADING_RE = /^(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/;
const FENCE_OPEN_RE = /^(`{3,}|~{3,})[ \t]*([\w+#.-]*)[ \t]*$/;
const FENCE_CLOSE_RE = /^(`{3,}|~{3,})[ \t]*$/;
const HR_RE = /^([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE_RE = /^> ?(.*)$/;
const BULLET_RE = /^( *)([-*+])(?: +(.*))?$/;
const ORDERED_RE = /^( *)(\d{1,9})([.)])(?: +(.*))?$/;
const TAB_WIDTH = 4;

/** Replace tabs with spaces up to the next multiple of four columns. */
export function expandTabs(line) {
  if (!line.includes('\t')) return line;
  let out = '';
  for (const ch of line) {
    out += ch === '\t' ? ' '.repeat(TAB_WIDTH - (out.length % TAB_WIDTH)) : ch;
  }
  return out;
}

function countIndent(line) {
  let n = 0;
  while (n < line.length && line[n] === ' ') n++;
  return n;
}

function stripClosingHashes(text) {
  if (/^#+$/.test(text)) return '';
  return text.replace(/[ \t]+#+[ \t]*$/, '');
}

function findFenceEnd(lines, from, opener) {
  for (let i = from; i < lines.length; i++) {
    const m = FENCE_CLOSE_RE.exec(lines[i]);
    if (m && m[1][0] === opener[0] && m[1].length >= opener.length) return i;
  }
  return -1;
}

function listItemToken(raw, line) {
  const bullet = BULLET_RE.exec(raw);
  if (bullet) {
    const indent = bullet[1].length;
    return {
      type: 'item', ordered: false, start: null, marker: bullet[2],
      indent, contentIndent: indent + bullet[2].length + 1,
      text: bullet[3] ?? '', raw, line,
    };
  }
  const ordered = ORDERED_RE.exec(raw);
  if (ordered) {
    const indent = ordered[1].length;
    const marker = ordered[2] + ordered[3];
    return {
      type: 'item', ordered: true, start: Number(ordered[2]), marker,
      indent, contentIndent: indent + marker.length + 1,
      text: ordered[4] ?? '', raw, line,
    };
  }
  return null;
}

/**
 * Split source text into line tokens:
 *   blank | heading | code | hr | quote | item | text
 * Each token has `raw`, `indent` and a 1-based `line`. Block constructs
 * other than list items are only recognised at indent 0.
 */
export function tokenize(src, firstLine = 1) {
  const lines = String(src).replace(/\r\n?/g, '\n').split('\n').map(expandTabs);
  const tokens = [];
  let i = 0;
  while (i < lines.length) {
    const raw = lines[i];
    const line = firstLine + i;
    if (raw.trim() === '') {
      tokens.push({ type: 'blank', raw: '', indent: 0, line });
      i++;
      continue;
    }
    const indent = countIndent(raw);
    if (indent === 0) {
      const fence = FENCE_OPEN_RE.exec(raw);
      if (fence) {
        const end = findFenceEnd(lines, i + 1, fence[1]);
        if (end === -1) throw new MarkdownError('Unclosed code fence', line);
        tokens.push({
          type: 'code', lang: fence[2] || null,
          value: lines.slice(i + 1, end).join('\n'), raw, indent, line,
        });
        i = end + 1;
        continue;
      }
      const heading = HEADING_RE.exec(raw);
      if (heading) {
        tokens.push({
          type: 'heading', level: heading[1].length,
          text: stripClosingHashes(heading[2] ?? ''), raw, indent, line,
        });
        i++;
        continue;
      }
      if (HR_RE.test(raw)) {
        tokens.push({ type: 'hr', raw, indent, line });
        i++;
        continue;
      }
      const quote = QUOTE_RE.exec(raw);
      if (quote) {
        tokens.push({ type: 'quote', text: quote[1], raw, indent, line });
        i++;
        continue;
      }
    }
    const item = listItemToken(raw, line);
    if (item) {
      tokens.push(item);
      i++;
      continue;
    }
    tokens.push({ type: 'text', text: raw.slice(indent), raw, indent, line });
    i++;
  }
  return tokens;
}

