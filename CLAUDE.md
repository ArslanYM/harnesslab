# harnesslab

A from-scratch TypeScript coding agent that profiles which harness settings make cheap models (DeepSeek, Qwen, GLM) work, with hidden-test tasks and honest statistics. Spec: `docs/superpowers/specs/2026-12-25-harnesslab-design.md` (§12 overrides). Plan: `docs/superpowers/plans/2026-12-25-harnesslab.md`.

## Commands
- `npm test` runs all unit tests (vitest). `npx vitest run tests/<file>.test.ts` runs one file.
- `npm run typecheck` runs `tsc --noEmit`.
- `npm run harnesslab -- <command>` runs the CLI with `.env` loaded.

## Hard rules
- **Never print, log, trace or commit the API key.** It lives only in `.env` (gitignored) as `HARNESSLAB_API_KEY`. Tool subprocesses get an allowlisted env without it.
- Grading uses hidden tests the agent never sees. Anything that lets the agent read `tasks/*/hidden` or `tasks/*/solution` invalidates the benchmark.

## Working mode (changed 2026-12-26)
- Claude builds everything. The author no longer writes code; the old AUTHOR-file teaching mode is retired.
- **Learning happens through short guides** in `docs/guides/`: one concept per file, readable in 2–3 minutes (about 300–450 words), plain language, with one concrete example from this repo. Add or update a guide whenever a new concept lands, and list it in `docs/guides/README.md`.
- When something matters for the author to understand (a trade-off, a surprising result, a decision with consequences), say it in one or two sentences in chat and point to the guide.
- Record real decisions in `DECISIONS.md`.
- Commits: plain messages, no Claude attribution lines.
