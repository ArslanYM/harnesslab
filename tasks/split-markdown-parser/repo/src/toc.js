import { inlineToText } from './plaintext.js';
import { escapeHtml, escapeAttr } from './escape.js';

/** "Hello, World!" -> "hello-world" */
export function slugify(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/[\s-]+/g, '-');
}

/**
 * Returns a function that hands out unique slugs: the second "intro"
 * becomes "intro-1", the third "intro-2", and so on. Empty slugs become
 * "section".
 */
export function createSlugger() {
  const seen = new Map();
  return (text) => {
    const base = slugify(text) || 'section';
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base}-${count}`;
  };
}

/**
 * Build a nested table of contents from the top-level headings of a
 * document: [{ level, text, slug, children }]. Headings deeper than
 * `maxLevel` are skipped (but still consume a slug so ids stay in sync
 * with renderHtml({ headingIds: true })).
 */
export function buildToc(doc, { maxLevel = 6 } = {}) {
  const slug = createSlugger();
  const root = { level: 0, children: [] };
  const stack = [root];
  for (const node of doc.children) {
    if (node.type !== 'heading') continue;
    const text = inlineToText(node.children);
    const entry = { level: node.level, text, slug: slug(text), children: [] };
    if (node.level > maxLevel) continue;
    while (stack[stack.length - 1].level >= node.level) stack.pop();
    stack[stack.length - 1].children.push(entry);
    stack.push(entry);
  }
  return root.children;
}

export function renderToc(entries) {
  if (entries.length === 0) return '';
  const items = entries.map((e) => {
    const link = `<a href="#${escapeAttr(e.slug)}">${escapeHtml(e.text)}</a>`;
    const nested = renderToc(e.children);
    return nested ? `<li>${link}\n${nested}</li>` : `<li>${link}</li>`;
  });
  return `<ul>\n${items.join('\n')}\n</ul>`;
}
