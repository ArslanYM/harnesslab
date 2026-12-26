# harnesslab site

Static project site: Vite + TypeScript, no framework, no runtime dependencies.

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

- `public/replay.json`: the run the hero replays. It is built from a real trace in
  `runs/<bench>/traces/*.jsonl`, with usernames and absolute paths removed and long
  outputs cut short. Its shape is `ReplayData` in `src/types.ts`.
- `public/report.json`: the numbers behind the bench section (`ReportData`). While
  `generatedAt` is `"placeholder"`, the page shows a "Sample numbers" badge. Running
  `harnesslab report` overwrites this file with real results, so restore it with
  `git checkout -- site/public/report.json` unless you mean to publish them.

## Layout

- `src/replay.ts`: the trace player (play, speed, scrub, meters, hidden-test verdict).
  Under `prefers-reduced-motion` it shows the finished run without animation.
- `src/bench.ts`: the four switches, model picker, forest plot, pass-against-cost view
  and the table. Each switch combination maps to one benchmarked config; combinations
  that were not benchmarked say so.
