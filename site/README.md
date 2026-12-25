# harnesslab site

Static project site: Vite + TypeScript + three.js.

```sh
npm install
npm run dev       # local dev server
npm run build     # type-check + build to dist/
npm run preview   # serve dist/ on :4173
```

## Results data

The Results section reads `public/report.json` (the `ReportData` shape from `src/types.ts`).
While `generatedAt` is `"placeholder"`, the page shows a "Sample data" badge. To publish
real numbers, replace the file with the JSON that `npx harnesslab report` writes.

## The black hole

`src/blackhole/` holds the hero renderer: a full-screen fragment shader that integrates
light rays around a Schwarzschild mass (`r_s = 1`), with a thin Doppler-beamed disk and a
photon-ring glow. three.js loads after first paint.

- Resolution drops by 20% steps whenever the average frame time exceeds 20 ms (floor 0.3×),
  and creeps back up after three seconds of fast frames.
- Rendering pauses when the hero is off-screen or the tab is hidden.
- Under `prefers-reduced-motion`, or without WebGL, the hero shows
  `public/blackhole-still.webp` (`blackhole-still-tall.webp` on narrow screens) over a CSS
  approximation.

URL flags for testing: `?static` forces the fallback, `?motion` ignores reduced motion,
and `?capture` renders a fixed 2× frame and exposes `window.__capture()` for regenerating the stills.
