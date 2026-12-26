import { escapeHtml, escapeAttr, sanitizeHref } from './escape.js';
import { inlineToText } from './plaintext.js';
import { createSlugger } from './toc.js';

/**
 * Render a document AST (see blocks.js / inline.js) to HTML.
 *
 * Options:
 *   headingIds  add id="slug" to headings (same slugs as buildToc)
 *   safeLinks   replace unsafe link schemes with "#" (default true)
 */
export function renderHtml(doc, options = {}) {
  const opts = {
    headingIds: Boolean(options.headingIds),
    safeLinks: options.safeLinks ?? true,
    slug: createSlugger(),
  };
  if (doc.type !== 'document') {
    throw new TypeError(`renderHtml expects a document node, got ${doc.type}`);
  }
  return renderBlocks(doc.children, opts);
}

function renderBlocks(nodes, opts) {
  return nodes.map((node) => renderBlock(node, opts)).join('\n');
}

function renderBlock(node, opts) {
  switch (node.type) {
    case 'heading': {
      const tag = `h${node.level}`;
      const id = opts.headingIds ? ` id="${escapeAttr(opts.slug(inlineToText(node.children)))}"` : '';
      return `<${tag}${id}>${renderInline(node.children, opts)}</${tag}>`;
    }
    case 'paragraph':
      return `<p>${renderInline(node.children, opts)}</p>`;
    case 'code': {
      const cls = node.lang ? ` class="language-${escapeAttr(node.lang)}"` : '';
      const body = node.value === '' ? '' : `${escapeHtml(node.value)}\n`;
      return `<pre><code${cls}>${body}</code></pre>`;
    }
    case 'hr':
      return '<hr>';
    case 'blockquote': {
      const inner = renderBlocks(node.children, opts);
      return inner ? `<blockquote>\n${inner}\n</blockquote>` : '<blockquote>\n</blockquote>';
    }
    case 'list':
      return renderList(node, opts);
    default:
      throw new TypeError(`Unknown block node: ${node.type}`);
  }
}

function renderList(list, opts) {
  const tag = list.ordered ? 'ol' : 'ul';
  const start = list.ordered && list.start !== 1 ? ` start="${list.start}"` : '';
  const items = list.items.map((item) => renderItem(item, list.tight, opts));
  return `<${tag}${start}>\n${items.join('\n')}\n</${tag}>`;
}

function renderItem(item, tight, opts) {
  if (item.children.length === 0) return '<li></li>';
  if (!tight) return `<li>\n${renderBlocks(item.children, opts)}\n</li>`;
  const parts = item.children.map((child) =>
    child.type === 'paragraph' ? renderInline(child.children, opts) : renderBlock(child, opts));
  const startsWithBlock = item.children[0].type !== 'paragraph';
  return `<li>${startsWithBlock ? '\n' : ''}${parts.join('\n')}</li>`;
}

// Entities that were escaped twice on their way through the pipeline are
// collapsed back to a single level before they reach the page.
function tidyEntities(html) {
  return html.replace(/&amp;(lt|gt|quot|amp);/g, '&$1;');
}

function renderInline(nodes, opts) {
  return nodes.map((node) => renderInlineNode(node, opts)).join('');
}

function renderInlineNode(node, opts) {
  switch (node.type) {
    case 'text':
      return tidyEntities(escapeHtml(node.value));
    case 'code':
      return `<code>${tidyEntities(escapeHtml(node.value))}</code>`;
    case 'em':
      return `<em>${renderInline(node.children, opts)}</em>`;
    case 'strong':
      return `<strong>${renderInline(node.children, opts)}</strong>`;
    case 'del':
      return `<del>${renderInline(node.children, opts)}</del>`;
    case 'break':
      return '<br>\n';
    case 'link': {
      const href = opts.safeLinks ? sanitizeHref(node.href) : node.href;
      const title = node.title !== null && node.title !== undefined
        ? ` title="${escapeAttr(node.title)}"`
        : '';
      return `<a href="${escapeAttr(href)}"${title}>${renderInline(node.children, opts)}</a>`;
    }
    default:
      throw new TypeError(`Unknown inline node: ${node.type}`);
  }
}
