# Start here (author's coding session)

Everything except three pieces is built and tested. Those three are yours. Each has a skeleton with numbered `// STEP n:` comments and failing tests that tell you when you're done. Do them in this order, because each one unlocks the next.

Open Claude Code in this folder. `CLAUDE.md` puts it in teaching mode: it explains, gives hints (concept → shape → line), and won't write these files for you unless you ask for the line.

## 0. Warm up (5 min)

```bash
npm install
npm test            # 43 tests fail on purpose; they're all in your three files
npm run harnesslab -- --help
npm run harnesslab -- check-tasks
```

## 1. `wilson()` in `src/report/stats.ts` (≈15 min)

The warm-up: one formula, written out in the comments. It gives a confidence interval for a pass rate.

```bash
npx vitest run tests/stats.test.ts
```

Done when stats is 14/14. Bonus: `tests/report.test.ts` goes green too (11 tests), because the report uses your function.

## 2. `applyEdit()` in `src/agent/tools/edit-match.ts` (≈30 min)

The search-replace edit: find `oldStr` exactly once in a file and replace it. You get four steps: empty check, count matches, handle 0 or 2+ matches with a helpful error, then slice.

```bash
npx vitest run tests/edit-match.test.ts tests/tools.test.ts
```

Done when edit-match.test.ts and tools.test.ts are all green. Think about this: why is "found twice" an error instead of "replace the first one"?

## 3. `runAgent()` in `src/agent/loop.ts` (≈1–2 h, the main event)

The agent loop: ask the model, run its tool calls, feed the results back, stop on `finish`, no tool call, or max steps. You get seven steps, and the test names say which step each one checks.

```bash
npx vitest run tests/loop.test.ts      # run after every STEP
npx vitest run tests/run-one.test.ts   # end-to-end with a fake model
```

Done when `npm test` is all green.

## 4. First real run (≈2¢)

**Predict first:** pass or fail? How many steps?

```bash
npm run harnesslab -- run --task date-off-by-one
npm run harnesslab -- show runs/adhoc/traces/<the file it prints>
```

## 5. Pilot gate (plan Task 8b, about $1)

Before the full bench, check that the switches move anything at all:

```bash
npm run harnesslab -- bench --configs full,baseline --k 5 --tasks <8 task ids> --dry-run
npm run harnesslab -- bench --configs full,baseline --k 5 --tasks <8 task ids> --bench-id pilot
```

If the Δ for `baseline` has a CI that excludes 0, go on. If not, stop and rethink the tasks or the story. Record the result in `DECISIONS.md` either way.

## 6. The full bench (about $4)

```bash
npm run harnesslab -- bench --dry-run
npm run harnesslab -- bench --k 3
npm run harnesslab -- export --format aider --out .aider.conf.yml
```

`bench` writes `site/public/report.json`, so the website shows real data. Then fill in the README's **Results** section. Only write the "+N points from flags" headline if the CIs support it.

## Open issues, to fix BEFORE the first real bench (Claude's job, not yours)

A second adversarial review (2026-12-26) confirmed these. Ask Claude to fix them first; nothing can run until your loop exists anyway.

1. **Critical: hidden tests can leak across trials through `/tmp`.** Agent code runs during grading, so it can copy `__hidden__/` to `/tmp`, and a later trial can read it. Fix: sandbox profile `(deny file-write*)`, then allow only the work dir and `/dev/null`/`/dev/tty`; give each command a private `TMPDIR` inside the work dir; deny reading `/tmp` and the real tmpdir except the work dir.
2. **High: a `setsid` daemon escapes the process-group kill** and keeps running. Fix: kill every process whose cwd or argv is inside the run dir after each command and before grading, or use a per-run uid or container.
3. **High: `read_file`/`write_file`/`edit_file` on a FIFO blocks the whole harness.** Fix: reject non-regular files in `withPath` (`src/agent/tools/index.ts`).
4. **High: isolation assumes the checkout is under `$HOME`.** Clone it to `/opt` or `/tmp` and `tasks/` and `.env` become readable. Fix: also deny the repo root (realpath) in `sandboxProfile`.
5. **Medium: slow start fails if the first run errors**, so the budget can overshoot. Fix: release the other workers only after the first *non-error* run, and average only non-error costs.
6. **Low:** deny `mach-lookup`, `appleevent-send` and `lsopen` in the sandbox (clipboard and `osascript` are reachable). Hide rows that are errors-only. Skip the budget check when nothing is left to run. Require a finite `--max-usd`. Exit 3 on an over-budget dry run.
