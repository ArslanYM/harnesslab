// Terminal windows: load a real CLI capture from public/terminal/<name>.ans, render its ANSI as
// HTML, and (for the hero) replay it line by line once it scrolls into view.
import { ansiToHtmlLines, escapeHtml } from './ansi';

const cache = new Map<string, Promise<string[]>>();
const plain = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&[a-z#0-9]+;/g, 'x');

function load(name: string): Promise<string[]> {
  let p = cache.get(name);
  if (!p) {
    p = fetch(`${import.meta.env.BASE_URL}terminal/${name}.ans`, { cache: 'no-cache' })
      .then((res) => {
        if (!res.ok) throw new Error(`${name}.ans returned ${res.status}`);
        return res.text();
      })
      .then((text) => {
        // lightToInk keeps captures made for dark terminals readable on the light window.
        const lines = ansiToHtmlLines(text, { lightToInk: true });
        while (lines.length && plain(lines[0]!).trim() === '') lines.shift();
        while (lines.length && plain(lines[lines.length - 1]!).trim() === '') lines.pop();
        return lines;
      });
    cache.set(name, p);
  }
  return p;
}

/**
 * data-pick selects lines: comma-separated "a-b" ranges (0-based, inclusive), "-n" for the last
 * n lines, and "gap" for an empty line.
 */
function pick(lines: string[], spec: string | undefined): string[] {
  if (!spec) return lines;
  const out: string[] = [];
  for (const part of spec.split(',').map((s) => s.trim())) {
    if (part === 'gap') out.push('');
    else if (/^-\d+$/.test(part)) out.push(...lines.slice(Number(part)));
    else {
      const [a, b] = part.split('-').map(Number);
      out.push(...lines.slice(a, (b ?? a!) + 1));
    }
  }
  return out;
}

const lineHtml = (l: string, cls = '') => `<span class="ln${cls}">${l || ' '}</span>`;

export function initTerminals(opts: { reduced: boolean }) {
  document.querySelectorAll<HTMLElement>('[data-term]').forEach((term) => {
    const body = term.querySelector<HTMLElement>('[data-term-body]');
    if (!body) return;
    load(term.dataset.term!)
      .then((all) => {
        const lines = pick(all, term.dataset.pick);
        if (term.hasAttribute('data-replay')) initReplay(term, body, lines, opts.reduced);
        else body.innerHTML = lines.map((l) => lineHtml(l)).join('');
      })
      .catch((err) => {
        body.innerHTML = lineHtml(`<span class="t-err">Could not load this capture (${escapeHtml(String(err))}).</span>`);
      });
  });
}

const COMMAND = 'npx @arslanym/harnesslab run --task date-off-by-one';

/** How long to wait before showing a line, from what the line is. */
function delayFor(text: string, prev: string): number {
  if (/^\s*╭/.test(text)) return 650; // the result card arrives after the hidden tests run
  if (/^\s*[│╰]/.test(text)) return 70;
  if (/^\s*“/.test(text)) return 520; // the model "thinking" before it speaks
  if (/^\s+\d\d\s/.test(text)) return /^\s*“/.test(prev) ? 260 : 340;
  if (/⟲/.test(text)) return 520; // test feedback after an edit
  return 90;
}

function initReplay(term: HTMLElement, body: HTMLElement, lines: string[], reduced: boolean) {
  const btn = term.querySelector<HTMLButtonElement>('[data-replay-btn]');
  const cmdLine = `<span class="ln ln--cmd"><span class="t-prompt">$</span> <span data-typed></span><span class="t-caret" data-caret></span><span class="t-ghost" data-ghost></span></span>`;
  body.innerHTML = cmdLine + lines.map((l) => lineHtml(l, ' is-pending')).join('');
  const typed = body.querySelector<HTMLElement>('[data-typed]')!;
  const ghost = body.querySelector<HTMLElement>('[data-ghost]')!;
  const caret = body.querySelector<HTMLElement>('[data-caret]')!;
  const rows = Array.from(body.querySelectorAll<HTMLElement>('.ln.is-pending'));
  const texts = lines.map(plain);
  let timers: number[] = [];

  const showAll = () => {
    typed.textContent = COMMAND;
    ghost.textContent = '';
    caret.hidden = true;
    rows.forEach((r) => r.classList.remove('is-pending'));
    term.removeAttribute('aria-busy');
  };

  const play = () => {
    timers.forEach(clearTimeout);
    timers = [];
    rows.forEach((r) => r.classList.add('is-pending'));
    caret.hidden = false;
    term.setAttribute('aria-busy', 'true');
    let t = 250;
    for (let i = 0; i <= COMMAND.length; i++) {
      timers.push(
        window.setTimeout(() => {
          typed.textContent = COMMAND.slice(0, i);
          ghost.textContent = COMMAND.slice(i);
        }, t),
      );
      t += i === 0 ? 0 : 26 + (COMMAND[i - 1] === ' ' ? 40 : 0);
    }
    t += 380;
    timers.push(window.setTimeout(() => (caret.hidden = true), t));
    rows.forEach((row, i) => {
      t += delayFor(texts[i]!, texts[i - 1] ?? '');
      timers.push(window.setTimeout(() => row.classList.remove('is-pending'), t));
    });
    timers.push(
      window.setTimeout(() => {
        term.removeAttribute('aria-busy');
        if (btn) btn.hidden = false;
      }, t + 200),
    );
  };

  if (reduced || !('IntersectionObserver' in window)) {
    showAll();
    return;
  }
  typed.textContent = '';
  ghost.textContent = COMMAND;
  btn?.addEventListener('click', () => {
    btn.hidden = true;
    play();
  });
  const io = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        io.disconnect();
        play();
      }
    },
    { threshold: 0.3 },
  );
  io.observe(term);
}
