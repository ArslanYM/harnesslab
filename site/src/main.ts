import './style.css';
import { initBench, renderBenchError } from './bench';
import { initCopyButtons } from './copy';
import { initReplay } from './replay';
import { loadReplay, loadReport } from './types';

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const live = document.querySelector<HTMLElement>('[data-live]');

const nav = document.querySelector<HTMLElement>('[data-nav]');
const onScroll = () => nav?.classList.toggle('is-solid', window.scrollY > 16);
window.addEventListener('scroll', onScroll, { passive: true });
onScroll();

initCopyButtons(live);

loadReplay()
  .then((d) => initReplay(d, { reduced, live }))
  .catch((err) => {
    const log = document.querySelector('[data-p-log]');
    if (log) log.innerHTML = `<li class="ev ev--empty">The replay could not load (${String(err)}).</li>`;
  });

loadReport()
  .then((d) => initBench(d, live))
  .catch(renderBenchError);
