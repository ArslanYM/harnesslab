import './style.css';
import { initCopyButtons } from './copy';
import { initLoop } from './loop';
import { renderResults, renderResultsError } from './results';
import { initSwitches } from './switches';
import { loadReport, type ReportData } from './types';
import type { BlackHoleHandle } from './blackhole';

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const params = new URLSearchParams(location.search);
const live = document.querySelector<HTMLElement>('[data-live]');

// ---------- nav ----------
const nav = document.querySelector<HTMLElement>('[data-nav]');

// ---------- hero: black hole + scroll drift ----------
const hero = document.querySelector<HTMLElement>('[data-hero]');
const canvas = document.querySelector<HTMLCanvasElement>('[data-bh]');
const drift = document.querySelector<HTMLElement>('[data-drift]');
let bh: BlackHoleHandle | null = null;

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

async function startHole() {
  if (!hero || !canvas) return;
  const forceStatic = params.has('static');
  if ((reduced && !params.has('motion')) || forceStatic || !hasWebGL()) return; // CSS / still image stays.
  try {
    const { startBlackHole } = await import('./blackhole');
    const capture = params.has('capture');
    bh = startBlackHole({
      canvas,
      observe: hero,
      capture,
      onReady: () => hero.classList.add('is-live'),
    });
    if (capture) {
      (window as unknown as { __capture: () => string }).__capture = () => canvas.toDataURL('image/webp', 0.92);
    }
    onScroll();
  } catch (err) {
    console.warn('Black hole disabled:', err);
  }
}

let ticking = false;
function onScroll() {
  ticking = false;
  const y = window.scrollY;
  nav?.classList.toggle('is-solid', y > 24);
  if (!hero) return;
  const h = hero.offsetHeight || 1;
  const p = Math.min(1, Math.max(0, y / (h * 0.85)));
  bh?.setScroll(p);
  if (drift && !reduced) {
    // The copy drifts up and toward the horizon and shrinks a little, as if pulled in.
    const wide = window.innerWidth / Math.max(1, window.innerHeight) > 1.15;
    const dx = wide ? p * Math.min(160, window.innerWidth * 0.1) : 0;
    const dy = -p * (wide ? 90 : 60);
    const s = 1 - p * 0.1;
    drift.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${s.toFixed(4)})`;
    drift.style.opacity = String(Math.max(0, 1 - p * 1.25));
  }
}
window.addEventListener(
  'scroll',
  () => {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(onScroll);
    }
  },
  { passive: true },
);
onScroll();

// Defer three.js until the page has painted so text is the LCP, not the shader.
const idle = (cb: () => void) =>
  'requestIdleCallback' in window
    ? (window as unknown as { requestIdleCallback: (cb: () => void, o: object) => void }).requestIdleCallback(cb, { timeout: 1200 })
    : setTimeout(cb, 200);
if (document.readyState === 'complete') idle(startHole);
else window.addEventListener('load', () => idle(startHole), { once: true });

// ---------- sections ----------
initLoop(reduced);
initCopyButtons(live);

let report: ReportData | null = null;
initSwitches(() => report, live);
loadReport()
  .then((d) => {
    report = d;
    renderResults(d);
  })
  .catch(renderResultsError);
