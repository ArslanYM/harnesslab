/**
 * Flatten inline nodes (or a block node) to plain text. Used for heading
 * slugs, the table of contents and link titles in summaries.
 */
export function inlineToText(nodes) {
  let out = '';
  for (const node of nodes) {
    switch (node.type) {
      case 'text':
      case 'code':
        out += node.value;
        break;
      case 'break':
        out += '\n';
        break;
      case 'em':
      case 'strong':
      case 'del':
      case 'link':
        out += inlineToText(node.children);
        break;
      default:
        throw new TypeError(`Unknown inline node: ${node.type}`);
    }
  }
  return out;
}

export function blockToText(node) {
  switch (node.type) {
    case 'document':
    case 'blockquote':
    case 'item':
      return node.children.map(blockToText).join('\n');
    case 'heading':
    case 'paragraph':
      return inlineToText(node.children);
    case 'code':
      return node.value;
    case 'hr':
      return '';
    case 'list':
      return node.items.map(blockToText).join('\n');
    default:
      throw new TypeError(`Unknown block node: ${node.type}`);
  }
}

/** Number of words in a document, counting code as words too. */
export function wordCount(doc) {
  const text = blockToText(doc).trim();
  if (text === '') return 0;
  return text.split(/\s+/).length;
}
