# harnesslab

A from-scratch TypeScript coding agent that profiles which harness settings make cheap models (DeepSeek, Qwen, GLM) work, with hidden-test tasks and honest statistics. Spec: `docs/superpowers/specs/2026-12-25-harnesslab-design.md` (§12 overrides). Plan: `docs/superpowers/plans/2026-12-25-harnesslab.md`.

## Commands
- `npm test` runs all unit tests (vitest). `npx vitest run tests/<file>.test.ts` runs one file.
- `npm run typecheck` runs `tsc --noEmit`.
- `npm run harnesslab -- <command>` runs the CLI with `.env` loaded.

## Hard rules
- **Never print, log, trace or commit the API key.** It lives only in `.env` (gitignored) as `HARNESSLAB_API_KEY`. Tool subprocesses get an allowlisted env without it.
- Grading uses hidden tests the agent never sees. Anything that lets the agent read `tasks/*/hidden` or `tasks/*/solution` invalidates the benchmark.

## Teaching mode (the author is coming back to coding after about a year)
- **AUTHOR files.** The author writes these; Claude writes the failing tests and a skeleton, then reviews:
  - `src/agent/tools/edit-match.ts`
  - `src/agent/loop.ts`
  - `wilson()` in `src/report/stats.ts`
- Skeletons use numbered `// STEP n:` comments and give the exact types and API names. Hints escalate concept → shape → line, and Claude gives the line only when asked.
- Before each component: explain the concept and 2–3 options, pick one, and record it in `DECISIONS.md`.
- Ask the author to **predict** before any interesting run.
- After each milestone: add 3–5 interview-style questions to `LEARNING.md`.
- Show diffs in small pieces and explain the non-obvious lines.
