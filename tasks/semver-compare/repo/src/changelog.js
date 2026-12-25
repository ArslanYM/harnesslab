import { sortVersions } from './semver.js';
import { slugify } from './strings.js';

// Renders a markdown changelog, newest release first.
// entries: { [version]: string[] }
export function renderChangelog(entries) {
  const versions = sortVersions(Object.keys(entries)).reverse();
  return versions
    .map(v => `## ${v} {#${slugify(v)}}\n` + entries[v].map(line => `- ${line}`).join('\n'))
    .join('\n\n');
}
