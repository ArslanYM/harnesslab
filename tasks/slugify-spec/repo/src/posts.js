import { slugify } from './slugify.js';
import { truncate } from './truncate.js';

// Builds the URL path and listing summary for a post.
export function postUrl(post) {
  const date = post.published.toISOString().slice(0, 10);
  return `/blog/${date}/${slugify(post.title, { maxLength: 60 })}`;
}

export function postSummary(post) {
  return truncate(post.body, 140);
}
