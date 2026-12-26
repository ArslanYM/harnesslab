// The bench: four switches pick a harness config, a model picker picks the
// model, and the chart and readout answer "what was that switch worth?".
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

function configFor(state: Record<SwitchKey, boolean>): string | null {
  const off = (Object.keys(state) as SwitchKey[]).filter((k) => !state[k]);
  if (off.length === 0) return 'full';
  if (off.length === 1) return OFF_CONFIG[off[0]];
  if (off.length === 4) return 'baseline';
  return null;
}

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
  const configs = CONFIGS.filter((c) => data.rows.some((r) => r.config === c));
  const row = (model: string, config: string): ReportRow | undefined =>
    data.rows.find((r) => r.model === model && r.config === config);

  const state: Record<SwitchKey, boolean> = { edit: true, feedback: true, todo: true, repair: true };
  let model = models[0];
  let view: 'pass' | 'cost' = 'pass';

  // ---------- model picker ----------
  modelsEl.setAttribute('role', 'group');
  modelsEl.innerHTML = models
    .map(
      (m) =>
        `<button type="button" data-model="${esc(m)}" aria-pressed="${m === model}">${esc(MODEL_LABEL[m] ?? m)}</button>`,
    )
    .join('');
  modelsEl.hidden = models.length < 2;
  modelsEl.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-model]');
    if (!b) return;
    model = b.dataset.model!;
    modelsEl.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    update();
  });

  // ---------- switches ----------
  const swEls = Array.from(root.querySelectorAll<HTMLElement>('[data-sw]'));
  swEls.forEach((li) => {
    const key = li.dataset.sw as SwitchKey;
    const btn = li.querySelector<HTMLButtonElement>('.toggle')!;
    btn.addEventListener('click', () => {
      state[key] = !state[key];
      syncSwitches();
      update();
      if (live) live.textContent = `${SWITCH_NAME[key]} ${state[key] ? 'on' : 'off'}`;
    });
  });
  const resetBtn = $<HTMLButtonElement>('[data-sw-reset]');
  resetBtn.addEventListener('click', () => {
    (Object.keys(state) as SwitchKey[]).forEach((k) => (state[k] = true));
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

  // ---------- view tabs ----------
  const tabs = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-view]'));
  tabs.forEach((t) =>
    t.addEventListener('click', () => {
      view = t.dataset.view as 'pass' | 'cost';
      tabs.forEach((x) => x.setAttribute('aria-selected', String(x === t)));
      chart.innerHTML = '';
      update();
    }),
  );

  // ---------- table ----------
  const tbody = $<HTMLTableSectionElement>('[data-table] tbody');
  tbody.innerHTML = models
    .flatMap((m) =>
      configs.map((c) => {
        const r = row(m, c);
        if (!r) return '';
        const d = r.deltaVsFull;
        return `<tr><td>${esc(MODEL_LABEL[m] ?? m)}</td><td>${esc(CONFIG_LABEL[c] ?? c)}</td><td class="num">${pct(
          r.pass1.mean,
        )}</td><td class="num">${pts(r.pass1.lo)} to ${pts(r.pass1.hi)}</td><td class="num">${pct(
          r.passHatK,
        )}</td><td class="num">${d ? `${signedPts(d.mean)}` : 'n/a'}</td><td class="num">${usd(
          r.usdPerTask,
        )}</td><td class="num">${r.meanSteps.toFixed(1)}</td></tr>`;
      }),
    )
    .join('');

  // ---------- readout ----------
  function renderReadout(sel: string | null) {
    const full = row(model, 'full');
    if (sel === null) {
      readout.innerHTML =
        'This combination was not benchmarked. The bench turns off one switch at a time, or all four at once.';
      return;
    }
    const r = row(model, sel);
    if (!r) {
      readout.textContent = `No results for ${CONFIG_LABEL[sel] ?? sel} on this model yet.`;
      return;
    }
    const passLine = `<strong>${pct(r.pass1.mean)}</strong> of runs pass (95% interval ${pts(r.pass1.lo)} to ${pts(
      r.pass1.hi,
    )}%), at ${usd(r.usdPerTask)} per task.`;
    if (sel === 'full' || !r.deltaVsFull || !full) {
      readout.innerHTML = `With the full harness, ${passLine} Turn a switch off to see what it adds.`;
      return;
    }
    const d = r.deltaVsFull;
    const what =
      sel === 'baseline' ? 'With every switch off' : `Without ${SWITCH_NAME[(Object.keys(OFF_CONFIG) as SwitchKey[]).find((k) => OFF_CONFIG[k] === sel)!]}`;
    const verdict =
      d.hi < 0
        ? 'The whole interval is below zero, so this feature clearly helps.'
        : d.lo > 0
          ? 'The whole interval is above zero, so this model does better without it.'
          : 'The interval crosses zero, so the bench cannot tell the two apart yet.';
    const cls = d.hi < 0 ? 'worse' : d.lo > 0 ? 'better' : 'unclear';
    readout.innerHTML = `${what}, ${passLine} That is <strong class="${cls}">${signedPts(d.mean)}</strong> against the full harness (${pts(
      d.lo,
    )} to ${pts(d.hi)}). ${verdict}`;
  }

  // ---------- pass-rate chart (dot and interval per config) ----------
  const W = 640;
  const L = 150;
  const R = 584;
  const ROW = 44;
  const TOP = 30;
  const x = (v: number) => L + v * (R - L);

  function buildPass(): SVGSVGElement {
    const H = TOP + configs.length * ROW + 8;
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('class', 'forest');
    svg.setAttribute('role', 'img');
    const grid = [0, 0.25, 0.5, 0.75, 1]
      .map(
        (t) =>
          `<line x1="${x(t)}" x2="${x(t)}" y1="${TOP - 8}" y2="${H - 4}" class="grid"/><text x="${x(t)}" y="${TOP - 14}" class="tick" text-anchor="middle">${t * 100}%</text>`,
      )
      .join('');
    const rows = configs
      .map(
        (c, i) => `<g class="row" data-c="${c}" transform="translate(0 ${TOP + i * ROW + ROW / 2})">
          <rect class="row__hit" x="0" y="${-ROW / 2}" width="${W}" height="${ROW}" rx="6"/>
          <text class="row__label" x="12" y="5">${esc(CONFIG_LABEL[c] ?? c)}</text>
          <rect class="row__ci" x="0" y="-1.5" width="1" height="3"/>
          <circle class="row__dot" r="6.5"/>
          <text class="row__val" x="${W - 8}" y="5" text-anchor="end"></text>
        </g>`,
      )
      .join('');
    svg.innerHTML = `${grid}<line class="ref" y1="${TOP - 8}" y2="${H - 4}"/>${rows}`;
    return svg;
  }

  function updatePass(svg: SVGSVGElement, sel: string | null) {
    const full = row(model, 'full');
    const ref = svg.querySelector<SVGLineElement>('.ref')!;
    ref.style.transform = `translateX(${full ? x(full.pass1.mean) : -100}px)`;
    const desc: string[] = [];
    svg.querySelectorAll<SVGGElement>('.row').forEach((g) => {
      const c = g.dataset.c!;
      const r = row(model, c);
      const ci = g.querySelector<SVGRectElement>('.row__ci')!;
      const dot = g.querySelector<SVGCircleElement>('.row__dot')!;
      const val = g.querySelector<SVGTextElement>('.row__val')!;
      g.classList.toggle('is-sel', c === sel);
      g.classList.toggle('is-dim', sel !== null && c !== sel);
      g.classList.toggle('is-empty', !r);
      if (!r) {
        val.textContent = 'not run';
        return;
      }
      ci.style.transform = `translateX(${x(r.pass1.lo)}px) scaleX(${Math.max(1, x(r.pass1.hi) - x(r.pass1.lo))})`;
      dot.style.transform = `translateX(${x(r.pass1.mean)}px)`;
      val.textContent = pct(r.pass1.mean);
      desc.push(`${CONFIG_LABEL[c]}: ${pct(r.pass1.mean)}, interval ${pts(r.pass1.lo)} to ${pts(r.pass1.hi)}`);
    });
    svg.setAttribute('aria-label', `Pass rate by harness config for ${MODEL_LABEL[model] ?? model}. ${desc.join('. ')}.`);
  }

  // ---------- cost chart (pass rate against cost per task) ----------
  const CW = 640;
  const CH = 380;
  const CL = 56;
  const CR = 600;
  const CT = 24;
  const CB = 330;
  let minUsd = 0;
  let maxUsd = 0;

  function buildCost(): SVGSVGElement {
    const costs = data.rows.map((r) => r.usdPerTask);
    const lo = Math.min(...costs);
    const hi = Math.max(...costs);
    const pad = (hi - lo) * 0.15 || hi * 0.2 || 0.001;
    minUsd = Math.max(0, lo - pad);
    maxUsd = hi + pad;
    const cx = (v: number) => CL + ((v - minUsd) / (maxUsd - minUsd)) * (CR - CL);
    const cy = (v: number) => CB - v * (CB - CT);
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${CW} ${CH}`);
    svg.setAttribute('class', 'scatter');
    svg.setAttribute('role', 'img');
    const yGrid = [0, 0.25, 0.5, 0.75, 1]
      .map(
        (t) =>
          `<line x1="${CL}" x2="${CR}" y1="${cy(t)}" y2="${cy(t)}" class="grid"/><text x="${CL - 10}" y="${cy(t) + 4}" class="tick" text-anchor="end">${t * 100}%</text>`,
      )
      .join('');
    const xTicks = [0, 0.25, 0.5, 0.75, 1]
      .map((t) => `<text x="${cx(minUsd + (maxUsd - minUsd) * t)}" y="${CB + 24}" class="tick" text-anchor="middle">${usd(minUsd + (maxUsd - minUsd) * t, 4)}</text>`)
      .join('');
    const pts = configs
      .map(
        (c) => `<g class="pt" data-c="${c}">
          <rect class="pt__ci" x="-1.5" y="0" width="3" height="1"/>
          <circle class="pt__dot" r="7"/>
          <text class="pt__label" x="12" y="4">${esc(CONFIG_LABEL[c] ?? c)}</text>
        </g>`,
      )
      .join('');
    svg.innerHTML = `${yGrid}${xTicks}<text class="axis" x="${CR}" y="${CH - 6}" text-anchor="end">Cost per task</text><text class="axis" x="${CL}" y="${CT - 10}" text-anchor="start">Pass rate</text>${pts}`;
    return svg;
  }

  function updateCost(svg: SVGSVGElement, sel: string | null) {
    const cx = (v: number) => CL + ((v - minUsd) / (maxUsd - minUsd)) * (CR - CL);
    const cy = (v: number) => CB - v * (CB - CT);
    const desc: string[] = [];
    svg.querySelectorAll<SVGGElement>('.pt').forEach((g) => {
      const c = g.dataset.c!;
      const r = row(model, c);
      g.classList.toggle('is-sel', c === sel);
      g.classList.toggle('is-dim', sel !== null && c !== sel);
      g.style.opacity = r ? '' : '0';
      if (!r) return;
      g.style.transform = `translate(${cx(r.usdPerTask)}px, ${cy(r.pass1.mean)}px)`;
      const ci = g.querySelector<SVGRectElement>('.pt__ci')!;
      const top = cy(r.pass1.hi) - cy(r.pass1.mean);
      ci.style.transform = `translateY(${top}px) scaleY(${Math.max(1, cy(r.pass1.lo) - cy(r.pass1.hi))})`;
      const label = g.querySelector<SVGTextElement>('.pt__label')!;
      const nearRight = cx(r.usdPerTask) > CR - 150;
      label.setAttribute('x', nearRight ? '-12' : '12');
      label.setAttribute('text-anchor', nearRight ? 'end' : 'start');
      desc.push(`${CONFIG_LABEL[c]}: ${pct(r.pass1.mean)} at ${usd(r.usdPerTask)}`);
    });
    // Keep labels from piling up: walk them top to bottom, pushing each below the last.
    const gap = window.innerWidth < 600 ? 24 : 16;
    const labels = configs
      .map((c) => ({ c, r: row(model, c) }))
      .filter((o): o is { c: string; r: ReportRow } => !!o.r)
      .map((o) => ({ ...o, y: cy(o.r.pass1.mean) }))
      .sort((a, b) => a.y - b.y);
    let last = -Infinity;
    labels.forEach((o) => {
      const want = Math.max(o.y, last + gap);
      last = want;
      const t = svg.querySelector<SVGTextElement>(`.pt[data-c="${o.c}"] .pt__label`)!;
      t.setAttribute('y', String(want - o.y + 4));
    });
    svg.setAttribute('aria-label', `Pass rate against cost per task for ${MODEL_LABEL[model] ?? model}. ${desc.join('. ')}.`);
  }

  // ---------- update ----------
  function update() {
    const sel = configFor(state);
    renderReadout(sel);
    let svg = chart.querySelector<SVGSVGElement>('svg');
    if (!svg) {
      svg = view === 'pass' ? buildPass() : buildCost();
      chart.appendChild(svg);
      // Let the first layout land without transitions.
      svg.classList.add('no-anim');
      requestAnimationFrame(() => requestAnimationFrame(() => svg!.classList.remove('no-anim')));
    }
    if (view === 'pass') updatePass(svg, sel);
    else updateCost(svg, sel);
    note.textContent =
      view === 'pass'
        ? 'Dot: share of runs that passed. Bar: 95% interval. Dashed line: the full harness.'
        : 'Higher is better, further left is cheaper. Vertical bars show the 95% interval.';
  }

  // Clicking a row in either chart sets the switches to match it.
  chart.addEventListener('click', (e) => {
    const g = (e.target as Element).closest<SVGGElement>('[data-c]');
    if (!g) return;
    const c = g.dataset.c!;
    (Object.keys(state) as SwitchKey[]).forEach((k) => {
      state[k] = c === 'baseline' ? false : OFF_CONFIG[k] !== c;
    });
    syncSwitches();
    update();
  });

  syncSwitches();
  update();
}

export function renderBenchError(err: unknown) {
  const chart = document.querySelector<HTMLElement>('[data-chart]');
  if (chart) chart.innerHTML = `<p class="chart__err">Results could not load (${esc(String(err))}). Run <code>npm run harnesslab -- report</code> to write <code>report.json</code>.</p>`;
}
