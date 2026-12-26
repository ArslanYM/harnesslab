// The hero's "results at a glance" card: one model's pass rate per harness config, as a dot and its 95%
// interval on a zoomed axis. Reads the same report.json as the explorer; hidden when there is no data.
import { CONFIGS, CONFIG_LABEL, MODEL_LABEL, MODEL_ORDER, esc, pct, pts, type ReportData } from './types';

const label = (c: string) => CONFIG_LABEL[c] ?? c;
const modelTitle = (m: string) => (MODEL_LABEL[m] ? `DeepSeek ${MODEL_LABEL[m]}` : m);

export function initGlance(data: ReportData) {
  const root = document.querySelector<HTMLElement>('[data-glance]');
  if (!root) return;

  const present = [...new Set(data.rows.map((r) => r.model))];
  const model = MODEL_ORDER.find((m) => present.includes(m)) ?? present[0];
  if (!model) return hideGlance();
  const mine = data.rows.filter((r) => r.model === model);
  const order = (c: string) => (CONFIGS.includes(c) ? CONFIGS.indexOf(c) : CONFIGS.length);
  const rows = [...mine].sort((a, b) => order(a.config) - order(b.config));

  // Zoomed axis: 60–100% unless an interval reaches lower, then down to the next 10.
  const minLo = Math.min(...rows.map((r) => r.pass1.lo));
  const lo = Math.min(0.6, Math.max(0, Math.floor(minLo * 10) / 10));
  const hi = 1;
  const x = (v: number) => `${(((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * 100).toFixed(2)}%`;
  const steps = Math.round((hi - lo) * 10);

  root.querySelector<HTMLElement>('[data-glance-title]')!.textContent = `${modelTitle(model)} · pass rate by harness`;

  // Gridlines as 1px boxes at each tick (box edges are pixel-snapped; the last sits inside the right edge).
  const grid = Array.from(
    { length: steps + 1 },
    (_, i) => `<i class="glance__grid" style="left:${i === steps ? 'calc(100% - 1px)' : x(lo + i / 10)}"></i>`,
  ).join('');

  // Significance is shown by an arrow beside the % as well as by colour (WCAG 1.4.1), keyed in the footer.
  let drops = 0;
  let gains = 0;
  root.querySelector<HTMLElement>('[data-glance-rows]')!.innerHTML = rows
    .map((r) => {
      const d = r.config === 'full' ? null : r.deltaVsFull;
      const worse = !!d && d.hi < 0;
      const better = !!d && d.lo > 0;
      if (worse) drops++;
      if (better) gains++;
      const cls = r.config === 'full' ? 'is-full' : worse ? 'is-worse' : better ? 'is-better' : '';
      const note = worse ? ', a significant drop' : better ? ', a significant gain' : '';
      const sig = worse || better ? `<span aria-hidden="true">${worse ? '↓' : '↑'}</span>` : '';
      return `<li class="glance__row ${cls}">
        <span class="glance__name">${esc(label(r.config))}</span>
        <span class="glance__track" aria-hidden="true">${grid}<i class="glance__ci" style="left:${x(r.pass1.lo)};right:calc(100% - ${x(r.pass1.hi)})"></i><i class="glance__dot" style="left:${x(r.pass1.mean)}"></i></span>
        <span class="glance__pct">${sig}${pct(r.pass1.mean)}<span class="sr-only"> pass, 95% interval ${pts(r.pass1.lo)}–${pts(r.pass1.hi)}%${note}</span></span>
      </li>`;
    })
    .join('');

  const ticks: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const v = lo + i / 10;
    ticks.push(`<span${i % 2 && i !== steps ? ' class="is-minor"' : ''} style="left:${x(v)}">${pct(v)}</span>`);
  }
  root.querySelector<HTMLElement>('[data-glance-axis]')!.innerHTML = `<span></span><span class="glance__ticks">${ticks.join('')}</span>`;

  const tasks = Math.max(...rows.map((r) => r.tasks));
  const runs = Math.max(1, Math.round(rows[0]!.n / Math.max(1, rows[0]!.tasks)));
  // Cost of the runs this card shows (one model), labelled with that scope rather than as a bench total.
  const n = rows.reduce((s, r) => s + r.n, 0);
  const total = rows.reduce((s, r) => s + r.usdPerTask * r.n, 0);
  const parts = [`${tasks} tasks × ${runs} runs per config`, 'lines are 95% intervals'];
  if (drops) parts.push('↓ significant drop vs full');
  if (gains) parts.push('↑ significant gain vs full');
  parts.push(`$${total.toFixed(2)} for ${n} runs`);
  // Separators are CSS ::before marks that get clipped at the start of each line (see .glance__meta),
  // so a wrapped line never starts or ends on a dangling '·'.
  root.querySelector<HTMLElement>('[data-glance-foot]')!.innerHTML =
    `<span class="glance__meta">${parts.map((part) => `<span>${esc(part)}</span>`).join('')}</span>`;

  root.hidden = false;
}

export function hideGlance() {
  const root = document.querySelector<HTMLElement>('[data-glance]');
  if (root) root.hidden = true;
}
