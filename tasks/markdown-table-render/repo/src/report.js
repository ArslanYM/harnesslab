import { renderHeading, renderList } from './markdown.js';

// Builds the weekly report body. Will use renderTable once it exists.
export function renderReport({ title, notes }) {
  return [renderHeading(title, 2), '', renderList(notes)].join('\n');
}
