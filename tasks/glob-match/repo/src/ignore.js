import { globMatch } from './glob.js';
import { normalizePath } from './paths.js';

// Parses the text of an ignore file into a list of patterns.
// Blank lines and lines starting with '#' are skipped.
export function parseIgnoreFile(text) {
  return text
    .split('\n')
    .map(line => line.trim())
    .filter(line => line !== '' && !line.startsWith('#'));
}

// True when the path matches any of the patterns.
export function isIgnored(path, patterns) {
  const p = normalizePath(path);
  return patterns.some(pattern => globMatch(pattern, p));
}
