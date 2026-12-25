// The loop diagram: one bright particle orbits the "harness" and lights each
// station as it passes. Paused off-screen; static under reduced motion.

const CX = 240;
const CY = 180;
const RX = 180;
const RY = 96;
const PERIOD = 7.5; // seconds per lap
const TRAIL = 16;

export function initLoop(reduced: boolean) {
  const svg = document.querySelector<SVGSVGElement>('[data-orbit]');
  if (!svg) return;
  const particle = svg.querySelector<SVGCircleElement>('[data-particle]');
  const trailG = svg.querySelector<SVGGElement>('[data-trail]');
  const stations = Array.from(svg.querySelectorAll<SVGGElement>('[data-station]'));
  const steps = Array.from(document.querySelectorAll<HTMLLIElement>('[data-loop-steps] li'));
  if (!particle || !trailG) return;

  const setActive = (i: number) => {
    stations.forEach((s, j) => s.classList.toggle('is-on', j === i));
    steps.forEach((s, j) => s.classList.toggle('is-on', j === i));
  };

  if (reduced) {
    stations.forEach((s) => s.classList.add('is-on'));
    steps.forEach((s) => s.classList.add('is-on'));
    return;
  }

  trailG.classList.add('orbit__trail');
  const trail: SVGCircleElement[] = [];
  for (let i = 0; i < TRAIL; i++) {
    const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    c.setAttribute('r', String(3.2 * (1 - i / TRAIL) + 0.6));
    c.setAttribute('opacity', String(0.55 * (1 - i / TRAIL)));
    trailG.appendChild(c);
    trail.push(c);
  }

  // theta = 0 at the top (model), increasing clockwise.
  const pos = (theta: number) => [CX + RX * Math.sin(theta), CY - RY * Math.cos(theta)] as const;

  let t = 0;
  let last = 0;
  let raf = 0;
  let active = -1;

  const frame = (ts: number) => {
    raf = 0;
    const dt = last ? Math.min(ts - last, 50) / 1000 : 0;
    last = ts;
    // Kepler-ish: faster near the bottom of the ellipse (closest to the viewer).
    const theta = (t / PERIOD) * Math.PI * 2;
    const speed = 1 + 0.35 * -Math.cos(theta);
    t = (t + dt * speed) % PERIOD;

    const th = (t / PERIOD) * Math.PI * 2;
    const [x, y] = pos(th);
    particle.setAttribute('cx', x.toFixed(2));
    particle.setAttribute('cy', y.toFixed(2));
    trail.forEach((c, i) => {
      const [tx, ty] = pos(th - (i + 1) * 0.045);
      c.setAttribute('cx', tx.toFixed(2));
      c.setAttribute('cy', ty.toFixed(2));
    });

    // Most recently passed station.
    const lap = ((th % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const idx = Math.floor(lap / ((Math.PI * 2) / 3));
    if (idx !== active) {
      active = idx;
      setActive(idx);
    }
    raf = requestAnimationFrame(frame);
  };

  const start = () => {
    if (!raf) raf = requestAnimationFrame(frame);
  };
  const stop = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    last = 0;
  };
  new IntersectionObserver(([e]) => (e.isIntersecting ? start() : stop())).observe(svg);
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
}
