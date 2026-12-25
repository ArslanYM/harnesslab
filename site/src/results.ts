import { CONFIGS, MODELS, modelInfo, pct, pts, signedPts, type ReportData, type ReportRow } from './types';

const SVG = 'http://www.w3.org/2000/svg';

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: Element) {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  parent?.appendChild(node);
  return node;
}

function sortRows(rows: ReportRow[]) {
  const mi = (r: ReportRow) => {
    const i = MODELS.findIndex((m) => m.id === r.model);
    return i < 0 ? 99 : i;
  };
  const ci = (r: ReportRow) => {
    const i = CONFIGS.indexOf(r.config);
    return i < 0 ? 99 : i;
  };
  return [...rows].sort((a, b) => mi(a) - mi(b) || ci(a) - ci(b) || a.config.localeCompare(b.config));
}

/** Bar with a 4px rounded data end and a square baseline. */
function barPath(x0: number, x1: number, y: number, h: number) {
  const w = Math.max(0, x1 - x0);
  const r = Math.min(4, w, h / 2);
  return `M${x0},${y} H${x0 + w - r} Q${x0 + w},${y} ${x0 + w},${y + r} V${y + h - r} Q${x0 + w},${y + h} ${x0 + w - r},${y + h} H${x0} Z`;
}

export function renderResults(data: ReportData) {
  const rows = sortRows(data.rows);
  const isSample = data.generatedAt === 'placeholder';

  const badge = document.querySelector<HTMLElement>('[data-sample-badge]');
  if (badge) badge.hidden = !isSample;
  document.querySelectorAll('[data-k]').forEach((n) => (n.textContent = String(data.k)));

  const note = document.querySelector<HTMLElement>('[data-chart-note]');
  if (note) {
    const first = rows[0];
    const key = 'The brightest bar in each group is the full harness, the reference for every Δ.';
    note.textContent = isSample
      ? `${key} These numbers are placeholders that show the shape of the report. They are not measurements.`
      : `${key} Generated ${new Date(data.generatedAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}, ${first?.tasks ?? '?'} tasks × k = ${data.k}.`;
  }

  renderLegend(rows);
  renderTable(rows);

  const host = document.querySelector<HTMLElement>('[data-chart]');
  if (!host) return;
  const draw = () => renderChart(host, rows);
  draw();
  let last = host.clientWidth;
  new ResizeObserver(() => {
    if (Math.abs(host.clientWidth - last) < 2) return;
    last = host.clientWidth;
    draw();
  }).observe(host);
}

function renderLegend(rows: ReportRow[]) {
  const legend = document.querySelector<HTMLElement>('[data-legend]');
  if (!legend) return;
  const present = MODELS.filter((m) => rows.some((r) => r.model === m.id));
  legend.innerHTML = present
    .map((m) => `<span><i style="background:${m.color}"></i>${m.label}</span>`)
    .join('');
}

function renderChart(host: HTMLElement, rows: ReportRow[]) {
  host.innerHTML = '';
  const W = Math.max(300, host.clientWidth);
  const narrow = W < 560;
  const labelW = narrow ? 104 : 140;
  const right = narrow ? 44 : 56;
  const rowH = narrow ? 24 : 26;
  const barH = 14;
  const groupGap = narrow ? 40 : 44;
  const top = 8;

  const groups = MODELS.map((m) => ({ m, rows: rows.filter((r) => r.model === m.id) })).filter((g) => g.rows.length);
  // Unknown models still get drawn, after the known ones.
  const known = new Set(MODELS.map((m) => m.id));
  for (const id of new Set(rows.filter((r) => !known.has(r.model)).map((r) => r.model))) {
    groups.push({ m: { ...modelInfo(id) }, rows: rows.filter((r) => r.model === id) });
  }

  const plotH = groups.reduce((s, g) => s + groupGap + g.rows.length * rowH, 0);
  const H = top + plotH + 28;
  const x0 = labelW;
  const x1 = W - right;
  const sx = (v: number) => x0 + Math.max(0, Math.min(1, v)) * (x1 - x0);

  const svg = el('svg', {
    viewBox: `0 0 ${W} ${H}`,
    width: W,
    height: H,
    role: 'img',
    'aria-label': `Horizontal bar chart of pass@1 with 95% confidence whiskers for ${rows.length} model and config pairs. The table below lists the same numbers.`,
  });

  // grid + axis
  const grid = el('g', { class: 'grid' }, svg);
  const axis = el('g', { class: 'axis' }, svg);
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    el('line', { x1: sx(t), x2: sx(t), y1: top, y2: top + plotH, 'shape-rendering': 'crispEdges' }, grid);
    const tx = el('text', { x: sx(t), y: top + plotH + 20, 'text-anchor': t === 0 ? 'start' : t === 1 ? 'end' : 'middle' }, axis);
    tx.textContent = `${Math.round(t * 100)}%`;
  }

  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.setAttribute('aria-hidden', 'true');
  host.appendChild(tip);

  let y = top;
  for (const g of groups) {
    y += groupGap;
    const gl = el('text', { x: 0, y: y - 12, class: 'group-label' }, svg);
    gl.textContent = g.m.label;
    for (const r of g.rows) {
      const row = el('g', { class: 'row' }, svg);
      el('rect', { class: 'hit', x: 0, y, width: W, height: rowH, rx: 4 }, row);
      const by = y + (rowH - barH) / 2;
      const lab = el('text', { x: 0, y: by + barH - 2, class: 'row-label' }, row);
      lab.textContent = r.config;
      el('path', { d: barPath(sx(0), sx(r.pass1.mean), by, barH), fill: g.m.color, opacity: r.config === 'full' ? 1 : 0.78 }, row);
      const cy = by + barH / 2;
      el('line', { class: 'whisker', x1: sx(r.pass1.lo), x2: sx(r.pass1.hi), y1: cy, y2: cy }, row);
      el('line', { class: 'whisker', x1: sx(r.pass1.lo), x2: sx(r.pass1.lo), y1: cy - 4, y2: cy + 4 }, row);
      el('line', { class: 'whisker', x1: sx(r.pass1.hi), x2: sx(r.pass1.hi), y1: cy - 4, y2: cy + 4 }, row);
      const v = el('text', { x: sx(r.pass1.hi) + 8, y: by + barH - 2, class: 'value' }, row);
      v.textContent = pct(r.pass1.mean);

      const show = (ev: PointerEvent) => {
        tip.innerHTML = tipHtml(r, g.m.label);
        const hb = host.getBoundingClientRect();
        let left = ev.clientX - hb.left + 14;
        const tw = tip.offsetWidth || 220;
        if (left + tw > hb.width) left = ev.clientX - hb.left - tw - 14;
        tip.style.left = `${Math.max(0, left)}px`;
        tip.style.top = `${y + rowH + 6}px`;
        tip.classList.add('is-on');
        row.classList.add('is-hover');
      };
      row.addEventListener('pointerenter', show);
      row.addEventListener('pointermove', show);
      row.addEventListener('pointerleave', () => {
        tip.classList.remove('is-on');
        row.classList.remove('is-hover');
      });
      y += rowH;
    }
  }

  host.prepend(svg);
}

function tipHtml(r: ReportRow, label: string) {
  const d = r.deltaVsFull;
  return `<b>${label}, ${r.config}</b><dl>
    <dt>pass@1</dt><dd>${pct(r.pass1.mean)}</dd>
    <dt>95% CI</dt><dd>${pct(r.pass1.lo)} – ${pct(r.pass1.hi)}</dd>
    <dt>pass^k</dt><dd>${pct(r.passHatK)}</dd>
    <dt>Δ vs full</dt><dd>${d ? signedPts(d.mean) : 'reference'}</dd>
    <dt>$/task</dt><dd>$${r.usdPerTask.toFixed(3)}</dd>
    <dt>trials</dt><dd>${r.n}</dd>
  </dl>`;
}

function renderTable(rows: ReportRow[]) {
  const tbody = document.querySelector<HTMLTableSectionElement>('[data-table] tbody');
  if (!tbody) return;
  let prev = '';
  tbody.innerHTML = rows
    .map((r) => {
      const m = modelInfo(r.model);
      const start = r.model !== prev;
      prev = r.model;
      const d = r.deltaVsFull;
      const delta = d
        ? `${signedPts(d.mean)} <span class="muted">[${pts(d.lo)}, ${pts(d.hi)}]</span>`
        : '<span class="muted">reference</span>';
      const cls = [start ? 'group-start' : '', r.config === 'full' ? 'is-full' : ''].filter(Boolean).join(' ');
      return `<tr${cls ? ` class="${cls}"` : ''}>
        <th scope="row" class="model-cell"><i style="background:${m.color}" aria-hidden="true"></i>${m.label}</th>
        <td>${r.config}</td>
        <td class="num">${pct(r.pass1.mean)}</td>
        <td class="num">${pct(r.pass1.lo)}–${pct(r.pass1.hi)}</td>
        <td class="num">${pct(r.passHatK)}</td>
        <td class="num">${delta}</td>
        <td class="num">$${r.usdPerTask.toFixed(3)}</td>
        <td class="num">${r.meanSteps}</td>
        <td class="num">${pct(r.bashEditRate)}</td>
      </tr>`;
    })
    .join('');
}

export function renderResultsError(err: unknown) {
  const host = document.querySelector<HTMLElement>('[data-chart]');
  if (host) {
    host.innerHTML = `<p class="chart__loading">Couldn't load report.json (${String(
      (err as Error)?.message ?? err,
    )}). Run <code>npx harnesslab report</code> and copy the output to <code>site/public/report.json</code>.</p>`;
  }
}
