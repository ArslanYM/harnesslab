import './style.css';
import { initBench, renderBenchError } from './bench';
import { initCopyButtons, wrapCommandWords } from './copy';
import { hideGlance, initGlance } from './glance';
import { initTerminals } from './terminal';
import { loadReport } from './types';

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const live = document.querySelector<HTMLElement>('[data-live]');

const nav = document.querySelector<HTMLElement>('[data-nav]');
const onScroll = () => nav?.classList.toggle('is-scrolled', window.scrollY > 8);
window.addEventListener('scroll', onScroll, { passive: true });
onScroll();

wrapCommandWords();
initCopyButtons(live);
initTerminals({ reduced });
drawBootstrap();

const report = loadReport();
report.then((d) => initBench(d, live)).catch(renderBenchError);
report.then(initGlance).catch(hideGlance);

/** The bootstrap illustration: a resampling histogram with its middle 95% in sky. Decorative. */
function drawBootstrap() {
  const g = document.querySelector<SVGGElement>('[data-boot]');
  if (!g) return;
  const n = 25;
  const bars: string[] = [];
  for (let i = 0; i < n; i++) {
    const z = (i - (n - 1) / 2) / 4.6;
    const h = 4 + 70 * Math.exp(-z * z);
    const x = 20 + i * 8;
    const inside = i >= 5 && i <= n - 6;
    bars.push(`<rect x="${x + 1}" y="${92 - h}" width="6" height="${h}" rx="2" class="${inside ? 'ill-boot__in' : 'ill-boot__out'}"/>`);
  }
  g.innerHTML = bars.join('');
}
