// ─────────────────────────────────────────────────────────────────────────────
// AUTHOR TASK 5 — you write this function. ~15 lines.
//
// Goal: replace `oldStr` with `newStr` inside `content`, but ONLY if `oldStr`
// appears EXACTLY ONCE. Otherwise return an error the MODEL will read, so make
// it helpful: the model uses your message to fix its next attempt.
//
// Run the tests after each step:
//   npx vitest run tests/edit-match.test.ts
//
// TypeScript refresher: the return type is a "discriminated union". `ok` tells
// you which shape you have:
//   return { ok: true, content: newText };          // success
//   return { ok: false, error: 'why it failed' };   // failure
// ─────────────────────────────────────────────────────────────────────────────

export function applyEdit(
  content: string,
  oldStr: string,
  newStr: string,
): { ok: true; content: string } | { ok: false; error: string } {
  // STEP 1: if oldStr is empty, return a failure.
  //         (An empty string "matches" everywhere — that would be chaos.)

  // STEP 2: count how many times oldStr appears in content.
  //         Hint: content.indexOf(oldStr, from) returns the position of the
  //         next match at or after `from`, or -1 if there is none. Loop it.
  //         Remember the position of the FIRST match — you need it in STEP 4.

  // STEP 3: handle the bad cases.
  //   0 matches  → error containing "not found".
  //                Bonus (one test needs it): if content contains '\r\n' and
  //                oldStr contains '\n', say the file has CRLF line endings.
  //   2+ matches → error like: `${count} matches — add more surrounding context to make old_str unique`

  // STEP 4: exactly one match → build the new string by SLICING around the
  //         first match position:
  //           before + newStr + after
  //         Why not content.replace(oldStr, newStr)? Try the "$&" test and see 🙂

  throw new Error('not implemented yet — start at STEP 1');
}
