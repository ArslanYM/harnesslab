import { MODELS, pts, signedPts, type ReportData } from './types';

/** Which ablation config corresponds to turning each switch off. */
const OFF_CONFIG: Record<string, { config: string; on: string; off: string }> = {
  edit: { config: 'whole-edit', on: 'search-replace', off: 'whole' },
  'test-feedback': { config: 'no-feedback', on: 'on', off: 'off' },
  todo: { config: 'no-todo', on: 'on', off: 'off' },
  'tool-repair': { config: 'no-repair', on: 'on', off: 'off' },
};

export function initSwitches(getData: () => ReportData | null, live: HTMLElement | null) {
  document.querySelectorAll<HTMLElement>('[data-switch]').forEach((card) => {
    const key = card.dataset.switch ?? '';
    const spec = OFF_CONFIG[key];
    const btn = card.querySelector<HTMLButtonElement>('.toggle');
    const val = card.querySelector<HTMLElement>('[data-val]');
    const delta = card.querySelector<HTMLElement>('[data-delta]');
    if (!spec || !btn || !val || !delta) return;

    btn.addEventListener('click', () => {
      const on = btn.getAttribute('aria-checked') !== 'true';
      btn.setAttribute('aria-checked', String(on));
      val.textContent = on ? spec.on : spec.off;
      card.classList.toggle('is-off', !on);

      const data = getData();
      if (on || !data) {
        delta.hidden = true;
        if (live) live.textContent = `--${key} set to ${val.textContent}`;
        return;
      }
      const sample = data.generatedAt === 'placeholder';
      const lines = MODELS.map((m) => {
        const row = data.rows.find((r) => r.model === m.id && r.config === spec.config);
        if (!row?.deltaVsFull) return '';
        const d = row.deltaVsFull;
        const cls = d.hi < 0 ? 'worse' : d.lo > 0 ? 'better' : '';
        return `<dt>${m.id}</dt><dd class="${cls}">${signedPts(d.mean)} <span class="ci">[${pts(d.lo)}, ${pts(d.hi)}]</span></dd>`;
      }).join('');
      delta.innerHTML = `<p class="cap">pass@1 change vs the full harness${sample ? ' (sample data)' : ''}</p>${lines}`;
      delta.hidden = false;
      if (live) live.textContent = `--${key} set to ${val.textContent}. ${delta.textContent?.replace(/\s+/g, ' ').trim()}`;
    });
  });
}
