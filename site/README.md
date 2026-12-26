# harnesslab site

Static product page: Vite + TypeScript, no framework, no runtime dependencies. Light theme
built from the shared design tokens (Inter + JetBrains Mono, sky accent, the four-bar mark).

```sh
npm install
npm run dev       # local dev server
npm run build     # type-check + build to dist/
npm run preview   # serve dist/ on :4173
```

Pushes to `main` that touch `site/` deploy to GitHub Pages through
`.github/workflows/pages.yml`. Asset paths are relative (`base: './'`), so the build
works under `/harnesslab/` or any other sub-path.

## Data files

- `public/terminal/*.ans`: real CLI output with its ANSI colours, captured with
  `FORCE_COLOR=3 COLORTERM=truecolor COLUMNS=80`. The page renders them in light
  terminal windows, so it shows exactly what the CLI prints.
  - `run.ans`: a `run` of `date-off-by-one` (the hero replays it; step 1 shows its
    header and result card).
  - `dryrun.ans`: `bench --dry-run`.
  - `report.ans`, `export.ans`: `report` and `export --format aider` for a bench.
  - `help.ans`: `--help` (not shown on the page yet; kept for reuse).

  To refresh one, run the CLI from the repo root and redirect stdout, for example
  `FORCE_COLOR=3 COLORTERM=truecolor COLUMNS=80 npm run -s harnesslab -- bench --dry-run > site/public/terminal/dryrun.ans`.
  Leading and trailing blank lines are trimmed when rendered.
- `public/report.json`: the numbers behind the Results section (`ReportData` in
  `src/types.ts`). While `generatedAt` is `"placeholder"`, the page shows a "Sample
  numbers" badge. Running `harnesslab report` overwrites this file with real results,
  so restore it with `git checkout -- site/public/report.json` unless you mean to
  publish them. The explorer handles one model (the picker hides) or several.
- `public/og.png`: the 1200×630 social card, a screenshot of a throwaway page built
  with the same CSS.

## Layout

- `src/ansi.ts`: ANSI SGR to HTML (24-bit, 256-colour, basic and bright colours, bold,
  dim, resets). Pure and unit-tested from the repo root (`tests/site-ansi.test.ts`).
  `lightToInk` maps near-white text, written for dark terminals, to ink so older
  captures stay readable on the light window.
- `src/terminal.ts`: loads the captures into every `[data-term]` window.
  `data-pick` selects lines (`"0-5,gap,-3"`). The hero window (`data-replay`) types
  the command and reveals the output line by line once, when it scrolls into view,
  with a Replay button afterwards. Under `prefers-reduced-motion` it shows the
  finished output.
- `src/bench.ts`: the Results explorer: model picker, the four harness switches, the
  readout, the dot-and-interval chart, pass rate against cost, and the table. All
  switches on is `full`, one off is that ablation, all off is `baseline`; other
  combinations say they were not benchmarked.
- `src/copy.ts`: copy buttons (`data-copy`, optional `data-copy-text`).
