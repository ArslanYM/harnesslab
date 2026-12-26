// The bench explorer: four switches pick a harness config, a model picker picks the model, and
// the readout and chart answer "what was that switch worth?". Reads public/report.json.
import {
  CONFIGS,
  CONFIG_LABEL,
  MODEL_LABEL,
  MODEL_ORDER,
  esc,
  pct,
  pts,
  signedPts,
  usd,
  type ReportData,
  type ReportRow,
} from './types';

type SwitchKey = 'edit' | 'feedback' | 'todo' | 'repair';
const KEYS: SwitchKey[] = ['edit', 'feedback', 'todo', 'repair'];
const OFF_CONFIG: Record<SwitchKey, string> = {
  edit: 'whole-edit',
  feedback: 'no-feedback',
  todo: 'no-todo',
  repair: 'no-repair',
};
const SWITCH_NAME: Record<SwitchKey, string> = {
  edit: 'targeted edits',
  feedback: 'test feedback',
  todo: 'the plan tool',
  repair: 'tool-call repair',
};

const SVGNS = 'http://www.w3.org/2000/svg';

/** All on = full, one off = that ablation, all off = baseline, anything else was not benchmarked. */
export function configFor(state: Record<SwitchKey, boolean>): string | null {
  const off = KEYS.filter((k) => !state[k]);
  if (off.length === 0) return 'full';
  if (off.length === 1) return OFF_CONFIG[off[0]!];
  if (off.length === 4) return 'baseline';
  return null;
}

const label = (c: string) => CONFIG_LABEL[c] ?? c;
const modelName = (m: string) => MODEL_LABEL[m] ?? m;
const range = (lo: number, hi: number) => `${pts(lo)}–${pts(hi)}%`;

export function initBench(data: ReportData, live: HTMLElement | null) {
  const root = document.querySelector<HTMLElement>('[data-bench]');
  if (!root) return;
  const $ = <T extends Element>(sel: string) => root.querySelector<T>(sel)!;
  const chart = $<HTMLElement>('[data-chart]');
  const note = $<HTMLElement>('[data-chart-note]');
  const readout = $<HTMLElement>('[data-readout]');
  const modelsEl = $<HTMLElement>('[data-models]');

  root.querySelectorAll<HTMLElement>('[data-k]').forEach((el) => (el.textContent = String(data.k)));
  $<HTMLElement>('[data-sample]').hidden = data.generatedAt !== 'placeholder';

  const present = [...new Set(data.rows.map((r) => r.model))];
  const models = [...MODEL_ORDER.filter((m) => present.includes(m)), ...present.filter((m) => !MODEL_ORDER.includes(m))];
  const configs = [
    ...CONFIGS.filter((c) => data.rows.some((r) => r.config === c)),
    ...[...new Set(data.rows.map((r) => r.config))].filter((c) => !CONFIGS.includes(c)),
  ];
  const row = (model: string, config: string): ReportRow | undefined =>
    data.rows.find((r) => r.model === model && r.config === config);

  const state: Record<SwitchKey, boolean> = { edit: true, feedback: true, todo: true, repair: true };
  let model = models[0]!;
  let view: 'pass' | 'cost' = 'pass';

  // ---------- model picker (hidden when there is only one model) ----------
  modelsEl.innerHTML = models
    .map((m) => `<button type="button" data-model="${esc(m)}" aria-pressed="${m === model}">${esc(modelName(m))}</button>`)
    .join('');
  $<HTMLElement>('[data-models-field]').hidden = models.length < 2;
  modelsEl.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-model]');
    if (!b) return;
    model = b.dataset.model!;
    modelsEl.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    if (view === 'cost') chart.innerHTML = '';
    update();
  });

  // ---------- switches ----------
  const swEls = Array.from(root.querySelectorAll<HTMLElement>('[data-sw]'));
  swEls.forEach((li) => {
    const key = li.dataset.sw as SwitchKey;
    li.querySelector<HTMLButtonElement>('.toggle')!.addEventListener('click', () => {
      state[key] = !state[key];
      syncSwitches();
      update();
      if (live) live.textContent = `${SWITCH_NAME[key]} ${state[key] ? 'on' : 'off'}`;
    });
  });
  const resetBtn = $<HTMLButtonElement>('[data-sw-reset]');
  resetBtn.addEventListener('click', () => {
    KEYS.forEach((k) => (state[k] = true));
    syncSwitches();
    update();
  });
  function syncSwitches() {
    swEls.forEach((li) => {
      const on = state[li.dataset.sw as SwitchKey];
      li.classList.toggle('is-off', !on);
      li.querySelector('.toggle')!.setAttribute('aria-checked', String(on));
    });
    resetBtn.hidden = Object.values(state).every(Boolean);
  }

  // ---------- view tabs (arrow keys move between them) ----------
  const tabs = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-view]'));
  const selectTab = (t: HTMLButtonElement) => {
    view = t.dataset.view as 'pass' | 'cost';
    tabs.forEach((x) => {
      x.setAttribute('aria-selected', String(x === t));
      x.tabIndex = x === t ? 0 : -1;
    });
    chart.innerHTML = '';
    update();
  };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => selectTab(t));
    t.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]!;
      next.focus();
      selectTab(next);
    });
  });

  // ---------- table ----------
  $<HTMLTableSectionElement>('[data-table] tbody').innerHTML = models
    .flatMap((m) =>
      configs.map((c) => {
        const r = row(m, c);
        if (!r) return '';
        const d = r.deltaVsFull;
        const cls = d ? (d.hi < 0 ? 'worse' : d.lo > 0 ? 'better' : '') : '';
        return `<tr><td>${esc(modelName(m))}</td><td>${esc(label(c))}</td><td class="num">${pct(r.pass1.mean)}</td><td class="num">${range(
          r.pass1.lo,
          r.pass1.hi,
        )}</td><td class="num">${pct(r.passHatK)}</td><td class="num ${cls}">${d ? signedPts(d.mean) : '<span class="muted">n/a</span>'}</td><td class="num">${usd(
          r.usdPerTask,
        )}</td><td class="num">${r.meanSteps.toFixed(1)}</td></tr>`;
      }),
    )
    .join('');

  // ---------- readout ----------
  function stat(name: string, value: string, cls = '') {
    return `<div class="stat"><dt>${name}</dt><dd class="${cls}">${value}</dd></div>`;
  }
  function renderReadout(sel: string | null) {
    const on = models.length > 1 ? ` on ${esc(modelName(model))}` : '';
    if (sel === null) {
      readout.innerHTML = `<p class="readout__config">Not benchmarked</p><p class="readout__text">The bench turns off one feature at a time, or all four at once. Switch one back on to see its numbers.</p>`;
      return;
    }
    const r = row(model, sel);
    if (!r) {
      readout.innerHTML = `<p class="readout__config">${esc(label(sel))}${on}</p><p class="readout__text">This bench did not run this config for this model.</p>`;
      return;
    }
    const d = sel === 'full' ? null : r.deltaVsFull;
    const cls = d ? (d.hi < 0 ? 'worse' : d.lo > 0 ? 'better' : 'unclear') : '';
    const stats = [
      stat('Pass rate', pct(r.pass1.mean)),
      stat('95% interval', range(r.pass1.lo, r.pass1.hi)),
      stat('Change vs full', d ? signedPts(d.mean) : '<span class="muted">the reference</span>', cls),
      stat('Cost per task', usd(r.usdPerTask)),
    ].join('');
    let text: string;
    if (!d) {
      text = `${pct(r.pass1.mean)} of runs pass with every feature on. Turn a feature off to see what it adds.`;
    } else {
      const off = KEYS.find((k) => OFF_CONFIG[k] === sel);
      const what = sel === 'baseline' ? 'With every feature off' : off ? `Without ${SWITCH_NAME[off]}` : label(sel);
      const verdict =
        d.hi < 0
          ? 'The interval of the change is entirely below zero, so this is a real loss: the feature helps.'
          : d.lo > 0
            ? 'The interval of the change is entirely above zero, so this model really does better without it.'
            : 'The interval of the change includes zero, so the bench cannot tell this apart from the full harness yet.';
      text = `${what}, the pass rate changes by ${signedPts(d.mean)} (interval ${pts(d.lo)} to ${pts(d.hi)}). ${verdict}`;
    }
    readout.innerHTML = `<p class="readout__config">${esc(label(sel))}${on}</p><dl class="readout__stats">${stats}</dl><p class="readout__text">${text}</p>`;
  }

  // ---------- pass-rate chart (dot and interval per config) ----------
  let W = 640;
  const ROW = 40;
  const TOP = 28;
  const L = () => (W < 480 ? 118 : 150);
  const narrow = () => W < 480;
  const R = () => W - (narrow() ? 16 : 56);
  const x = (v: number) => L() + v * (R() - L());

  function buildPass(): SVGSVGElement {
    const H = TOP + configs.length * ROW + 6;
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('width', String(W));
    svg.setAttribute('height', String(H));
    svg.setAttribute('class', 'forest');
    svg.setAttribute('role', 'img');
    const grid = [0, 0.25, 0.5, 0.75, 1]
      .map(
        (t) =>
          `<line x1="${x(t)}" x2="${x(t)}" y1="${TOP - 6}" y2="${H - 4}" class="grid"/><text x="${x(t)}" y="${TOP - 12}" class="tick" text-anchor="middle">${t * 100}%</text>`,
      )
      .join('');
    const rows = configs
      .map(
        (c, i) => `<g class="row" data-c="${esc(c)}" transform="translate(0 ${TOP + i * ROW + ROW / 2})">
          <title></title>
          <rect class="row__hit" x="0" y="${-ROW / 2 + 2}" width="${W}" height="${ROW - 4}" rx="8"/>
          <text class="row__label" x="10" y="4.5">${esc(label(c))}</text>
          <line class="row__ci" x1="0" x2="0" y1="0" y2="0"/>
          <circle class="row__dot" r="6"/>
          ${narrow() ? '' : `<text class="row__val" x="${W - 8}" y="4.5" text-anchor="end"></text>`}
        </g>`,
      )
      .join('');
    svg.innerHTML = `${grid}<line class="ref" x1="0" x2="0" y1="${TOP - 6}" y2="${H - 4}"/>${rows}`;
    return svg;
  }

  function updatePass(svg: SVGSVGElement, sel: string | null) {
    const full = row(model, 'full');
    const ref = svg.querySelector<SVGLineElement>('.ref')!;
    const rx = full ? x(full.pass1.mean) : -100;
    ref.setAttribute('x1', String(rx));
    ref.setAttribute('x2', String(rx));
    const desc: string[] = [];
    svg.querySelectorAll<SVGGElement>('.row').forEach((g) => {
      const c = g.dataset.c!;
      const r = row(model, c);
      const ci = g.querySelector<SVGLineElement>('.row__ci')!;
      const dot = g.querySelector<SVGCircleElement>('.row__dot')!;
      const val = g.querySelector<SVGTextElement>('.row__val');
      g.classList.toggle('is-sel', c === sel);
      g.classList.toggle('is-empty', !r);
      if (!r) {
        if (val) val.textContent = 'not run';
        g.querySelector('title')!.textContent = `${label(c)}: not run`;
        return;
      }
      ci.setAttribute('x1', String(x(r.pass1.lo)));
      ci.setAttribute('x2', String(x(r.pass1.hi)));
      dot.style.transform = `translateX(${x(r.pass1.mean)}px)`;
      if (val) val.textContent = pct(r.pass1.mean);
      const line = `${label(c)}: ${pct(r.pass1.mean)} pass, 95% interval ${range(r.pass1.lo, r.pass1.hi)}, ${usd(r.usdPerTask)} per task`;
      g.querySelector('title')!.textContent = line;
      desc.push(line);
    });
    svg.setAttribute('aria-label', `Pass rate by harness config for ${modelName(model)}. ${desc.join('. ')}.`);
  }

  // ---------- cost chart (pass rate against cost per task) ----------
  const CT = 30;
  let CH = 360;
  const CL = 48;
  const CR = () => W - 20;
  const CB = () => CH - 46;
  let minUsd = 0;
  let maxUsd = 0;
  const cx = (v: number) => CL + ((v - minUsd) / (maxUsd - minUsd)) * (CR() - CL);
  const cy = (v: number) => CB() - v * (CB() - CT);

  function buildCost(): SVGSVGElement {
    CH = W < 480 ? 320 : 360;
    // Scale to the current model: models can differ in price by 10x, which would bunch one model's dots.
    const costs = data.rows.filter((r) => r.model === model).map((r) => r.usdPerTask);
    const lo = Math.min(...costs);
    const hi = Math.max(...costs);
    const pad = (hi - lo) * 0.15 || hi * 0.2 || 0.001;
    minUsd = Math.max(0, lo - pad);
    maxUsd = hi + pad;
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${CH}`);
    svg.setAttribute('width', String(W));
    svg.setAttribute('height', String(CH));
    svg.setAttribute('class', 'scatter');
    svg.setAttribute('role', 'img');
    const yGrid = [0, 0.25, 0.5, 0.75, 1]
      .map(
        (t) =>
          `<line x1="${CL}" x2="${CR()}" y1="${cy(t)}" y2="${cy(t)}" class="grid"/><text x="${CL - 8}" y="${cy(t) + 4}" class="tick" text-anchor="end">${t * 100}%</text>`,
      )
      .join('');
    const ticks = W < 480 ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1];
    const xTicks = ticks
      .map((t) => {
        const v = minUsd + (maxUsd - minUsd) * t;
        const anchor = t === 0 ? 'start' : t === 1 ? 'end' : 'middle';
        return `<text x="${cx(v)}" y="${CB() + 20}" class="tick" text-anchor="${anchor}">${usd(v, 4)}</text>`;
      })
      .join('');
    const dots = configs
      .map(
        (c) => `<g class="pt" data-c="${esc(c)}">
          <title></title>
          <line class="pt__ci" x1="0" x2="0" y1="0" y2="0"/>
          <circle class="pt__hit" r="16"/>
          <circle class="pt__dot" r="6"/>
          <text class="pt__label" x="11" y="4">${esc(label(c))}</text>
        </g>`,
      )
      .join('');
    svg.innerHTML = `${yGrid}${xTicks}<text class="axis" x="${CR()}" y="${CH - 6}" text-anchor="end">Cost per task, cheaper to the left</text><text class="axis" x="${CL - 8}" y="${CT - 14}" text-anchor="start">Pass rate</text>${dots}`;
    return svg;
  }

  function updateCost(svg: SVGSVGElement, sel: string | null) {
    const desc: string[] = [];
    svg.querySelectorAll<SVGGElement>('.pt').forEach((g) => {
      const c = g.dataset.c!;
      const r = row(model, c);
      g.classList.toggle('is-sel', c === sel);
      g.style.display = r ? '' : 'none';
      if (!r) return;
      g.setAttribute('transform', `translate(${cx(r.usdPerTask)} ${cy(r.pass1.mean)})`);
      const ci = g.querySelector<SVGLineElement>('.pt__ci')!;
      ci.setAttribute('y1', String(cy(r.pass1.hi) - cy(r.pass1.mean)));
      ci.setAttribute('y2', String(cy(r.pass1.lo) - cy(r.pass1.mean)));
      const t = g.querySelector<SVGTextElement>('.pt__label')!;
      const nearRight = cx(r.usdPerTask) > CR() - 130;
      t.setAttribute('x', nearRight ? '-11' : '11');
      t.setAttribute('text-anchor', nearRight ? 'end' : 'start');
      const line = `${label(c)}: ${pct(r.pass1.mean)} pass at ${usd(r.usdPerTask)} per task`;
      g.querySelector('title')!.textContent = line;
      desc.push(line);
    });
    // Keep labels from piling up: walk them top to bottom, pushing each below the last.
    const placed = configs
      .map((c) => ({ c, r: row(model, c) }))
      .filter((o): o is { c: string; r: ReportRow } => !!o.r)
      .map((o) => ({ ...o, y: cy(o.r.pass1.mean) }))
      .sort((a, b) => a.y - b.y);
    let last = -Infinity;
    placed.forEach((o) => {
      const want = Math.max(o.y, last + 16);
      last = want;
      svg.querySelector<SVGTextElement>(`.pt[data-c="${CSS.escape(o.c)}"] .pt__label`)!.setAttribute('y', String(want - o.y + 4));
    });
    svg.setAttribute('aria-label', `Pass rate against cost per task for ${modelName(model)}. ${desc.join('. ')}.`);
  }

  // ---------- update ----------
  function update() {
    const sel = configFor(state);
    renderReadout(sel);
    let svg = chart.querySelector<SVGSVGElement>('svg');
    if (!svg) {
      W = Math.round(Math.max(300, Math.min(760, chart.clientWidth || 640)));
      svg = view === 'pass' ? buildPass() : buildCost();
      chart.appendChild(svg);
      svg.classList.add('no-anim');
      requestAnimationFrame(() => requestAnimationFrame(() => svg!.classList.remove('no-anim')));
    }
    chart.classList.toggle('has-sel', sel !== null);
    if (view === 'pass') updatePass(svg, sel);
    else updateCost(svg, sel);
    note.textContent =
      view === 'pass'
        ? 'Dot: share of runs that passed. Line: 95% interval. Dashed line: the full harness. Click a row to select it.'
        : 'Higher passes more, further left costs less. Vertical lines: 95% interval. Click a dot to select it.';
  }

  // Clicking a row or dot sets the switches to match that config.
  chart.addEventListener('click', (e) => {
    const g = (e.target as Element).closest<SVGGElement>('[data-c]');
    if (!g) return;
    const c = g.dataset.c!;
    if (c !== 'full' && c !== 'baseline' && !Object.values(OFF_CONFIG).includes(c)) return;
    KEYS.forEach((k) => (state[k] = c === 'baseline' ? false : OFF_CONFIG[k] !== c));
    syncSwitches();
    update();
  });

  // Rebuild the chart at its new width when the layout changes.
  let lastWidth = chart.clientWidth;
  let raf = 0;
  new ResizeObserver(() => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      if (Math.abs(chart.clientWidth - lastWidth) < 8) return;
      lastWidth = chart.clientWidth;
      chart.innerHTML = '';
      update();
    });
  }).observe(chart);

  syncSwitches();
  update();
}

export function renderBenchError(err: unknown) {
  const chart = document.querySelector<HTMLElement>('[data-chart]');
  if (chart)
    chart.innerHTML = `<p class="chart__err">Results could not load (${esc(String(err))}). Run <code>npx @arslanym/harnesslab report</code> to write <code>report.json</code>.</p>`;
}
