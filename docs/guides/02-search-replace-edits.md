# 2. How an agent edits a file

*2-minute read · code: `src/agent/tools/edit-match.ts`, `src/agent/tools/index.ts`*

## Two ways to change a file

**Whole-file rewrite (`write_file`).** The model sends the complete new file. This is simple and hard to get "wrong", but on a 300-line file it pays for 300 lines of output to change one, and models sometimes drop or "tidy" unrelated lines along the way.

**Search-replace (`edit_file`).** The model sends a snippet that's already in the file (`old_str`) and what should replace it (`new_str`). This is cheap and precise, but the snippet has to match **exactly**, down to every space.

harnesslab's `edit` switch picks one of these. Which one works better depends on the model, and that's the point of measuring it.

## The one rule: exactly one match

```
old_str found 0 times → error: "not found. Re-read the file and copy the exact text"
old_str found 2 times → error: "2 matches — add more surrounding context"
old_str found 1 time  → replace it
```

Why is two matches an error instead of "just replace the first"? Imagine `return total;` appears in two functions. Replacing the first one quietly edits the wrong function, the tests fail for a confusing reason, and the model wastes steps chasing it. A clear error costs one step and points at the fix.

## Error messages are written for the model

The model reads these messages and uses them to try again. So "not found" also says *how to fix it* (re-read and copy exactly). If the file uses Windows line endings (`\r\n`), the message says so, because that's an invisible reason a match fails.

## A sneaky bug we avoid

JavaScript's `content.replace(old, new)` treats `$&` and `$1` in the *replacement* text as special patterns. If the model's new code contains `$&` (say, in a regex), `replace` would mangle it. So `applyEdit` slices the string instead:

```ts
content.slice(0, first) + newStr + content.slice(first + oldStr.length)
```

## What to watch in results

The report's **bash-edit %** column counts how often the model skipped the edit tool and changed files with shell commands (`sed`, `cat > file`). A high number suggests the model doesn't trust, or can't use, the edit tool it was given.
