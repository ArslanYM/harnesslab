import { TemplateSyntaxError } from './errors.js';

/**
 * Template lexer: splits a template into text, output and tag tokens.
 *
 *   text           -> { type: 'text', value, pos }
 *   {{ expr }}     -> { type: 'output', source, pos }
 *   {% name ... %} -> { type: 'tag', source, pos }
 *   {# comment #}  -> dropped
 *
 * For output and tag tokens `source` is the raw text between the delimiters
 * (without the optional `-` trim markers) and `pos` is the offset of the first
 * character of `source` in the template, so expression errors can be
 * reported at their absolute position.
 *
 * Whitespace control: `{{-` / `{%-` / `{#-` strip whitespace at the end of
 * the preceding text, `-}}` / `-%}` / `-#}` strip whitespace at the start of
 * the following text.
 */

const OPENERS = {
  '{{': { type: 'output', close: '}}', what: 'output tag' },
  '{%': { type: 'tag', close: '%}', what: 'block tag' },
  '{#': { type: 'comment', close: '#}', what: 'comment' },
};

export function tokenize(source) {
  const tokens = [];
  let pos = 0;
  let trimNext = false;

  while (pos < source.length) {
    const start = findOpener(source, pos);
    const textEnd = start === -1 ? source.length : start;
    let text = source.slice(pos, textEnd);
    let textPos = pos;

    if (trimNext) {
      const trimmed = text.replace(/^\s+/, '');
      textPos += text.length - trimmed.length;
      text = trimmed;
      trimNext = false;
    }

    if (start === -1) {
      pushText(tokens, text, textPos);
      break;
    }

    const opener = OPENERS[source.slice(start, start + 2)];
    let innerStart = start + 2;
    if (source[innerStart] === '-') {
      text = text.replace(/\s+$/, '');
      innerStart++;
    }
    pushText(tokens, text, textPos);

    const closeAt = findCloser(source, innerStart, opener);
    if (closeAt === -1) {
      throw new TemplateSyntaxError(`Unclosed ${opener.what}`, start);
    }

    let innerEnd = closeAt;
    if (innerEnd > innerStart && source[innerEnd - 1] === '-') {
      innerEnd--;
      trimNext = true;
    }

    if (opener.type !== 'comment') {
      const raw = source.slice(innerStart, innerEnd);
      tokens.push({ type: opener.type, source: raw, pos: innerStart });
    }
    pos = closeAt + 2;
  }

  return tokens;
}

function pushText(tokens, value, pos) {
  if (value.length === 0) return;
  const last = tokens[tokens.length - 1];
  if (last && last.type === 'text' && last.pos + last.value.length === pos) {
    last.value += value;
    return;
  }
  tokens.push({ type: 'text', value, pos });
}

function findOpener(source, from) {
  for (let i = from; i < source.length - 1; i++) {
    if (source[i] !== '{') continue;
    const next = source[i + 1];
    if (next === '{' || next === '%' || next === '#') return i;
  }
  return -1;
}

/**
 * Find the closing delimiter of a tag. Inside output and block tags, quoted
 * strings are skipped so that `{{ "}}" }}` works. Comments are not scanned
 * for strings.
 */
function findCloser(source, from, opener) {
  const { close } = opener;
  let i = from;
  while (i < source.length - 1) {
    const ch = source[i];
    if (opener.type !== 'comment' && (ch === '"' || ch === "'")) {
      i = skipString(source, i);
      if (i === -1) return -1;
      continue;
    }
    if (ch === close[0] && source[i + 1] === close[1]) return i;
    i++;
  }
  return -1;
}

function skipString(source, start) {
  const quote = source[start];
  let i = start + 1;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === quote) return i + 1;
    if (ch === '\n') return i; // let the expression parser report it
    i++;
  }
  return -1;
}

/**
 * Split the source of a block tag into its name and the rest, keeping track
 * of the offset of the rest so expression positions stay absolute.
 *
 *   splitTag({ source: ' if user.admin ', pos: 12 })
 *     -> { name: 'if', rest: 'user.admin ', restPos: 16 }
 */
export function splitTag(token) {
  const m = /^\s*([A-Za-z_]\w*)/.exec(token.source);
  if (!m) {
    const lead = token.source.length - token.source.trimStart().length;
    throw new TemplateSyntaxError('Expected a tag name', token.pos + lead);
  }
  const nameEnd = m[0].length;
  const afterName = token.source.slice(nameEnd);
  const lead = afterName.length - afterName.trimStart().length;
  return {
    name: m[1],
    namePos: token.pos + nameEnd - m[1].length,
    rest: afterName.slice(lead),
    restPos: token.pos + nameEnd + lead,
  };
}
