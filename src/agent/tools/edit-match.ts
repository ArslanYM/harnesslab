// Search-replace editing: replace `oldStr` with `newStr`, but only if `oldStr` appears EXACTLY ONCE.
// Guide: docs/guides/02-search-replace-edits.md
//
// The error messages are written for the MODEL: it reads them and uses them to fix its next attempt.

export function applyEdit(
  content: string,
  oldStr: string,
  newStr: string,
): { ok: true; content: string } | { ok: false; error: string } {
  if (oldStr === '') return { ok: false, error: 'old_str must not be empty' };

  // Count non-overlapping matches, remembering where the first one starts.
  let count = 0, first = -1, from = 0;
  for (;;) {
    const i = content.indexOf(oldStr, from);
    if (i === -1) break;
    if (first === -1) first = i;
    count++;
    from = i + oldStr.length;
  }

  if (count === 0) {
    const crlf = content.includes('\r\n') && oldStr.includes('\n') ? ' (note: the file uses CRLF line endings)' : '';
    return { ok: false, error: `old_str not found${crlf}. Re-read the file and copy the exact text, including whitespace.` };
  }
  // Ambiguous: replacing "the first one" would silently edit the wrong place.
  if (count > 1) return { ok: false, error: `${count} matches — add more surrounding context to make old_str unique` };

  // Slice, don't use String.replace: replace() treats "$&" and "$1" in newStr as special patterns.
  return { ok: true, content: content.slice(0, first) + newStr + content.slice(first + oldStr.length) };
}
