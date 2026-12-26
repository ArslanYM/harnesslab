// Copy buttons. A button with data-copy copies its data-copy-text, or else the <code> next to it.
export function initCopyButtons(live: HTMLElement | null) {
  document.querySelectorAll<HTMLButtonElement>('[data-copy]').forEach((btn) => {
    const text = btn.dataset.copyText ?? btn.parentElement?.querySelector('code')?.textContent?.trim() ?? '';
    if (!text) return;
    btn.setAttribute('aria-label', `Copy ${text}`);
    // The element whose text flips to "Copied": a labelled span inside the button, or the button itself.
    const labelEl = btn.querySelector<HTMLElement>('.mono') ?? btn;
    const original = labelEl.textContent ?? '';
    let timer = 0;
    btn.addEventListener('click', async () => {
      let ok = true;
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        ok = fallbackCopy(text);
      }
      labelEl.textContent = ok ? 'Copied' : 'Press ⌘C';
      btn.classList.toggle('is-done', ok);
      if (live) live.textContent = ok ? `Copied ${text}` : 'Copy failed. Select the command and copy it manually.';
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        labelEl.textContent = original;
        btn.classList.remove('is-done');
      }, 1600);
    });
  });
}

function fallbackCopy(text: string): boolean {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

/**
 * Put each word of a command box's <code> in a nowrap span, so on narrow screens a command
 * wraps only at spaces ("npx @arslanym/harnesslab bench" / "--dry-run") or after the "=" of KEY=value,
 * never inside a flag.
 * The spaces stay as text between the spans, so textContent (and the copied command) is unchanged.
 */
export function wrapCommandWords(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>('.cmd code').forEach((code) => {
    if (code.children.length) return;
    const words = (code.textContent ?? '').trim().split(/\s+/).filter(Boolean);
    code.textContent = '';
    words.forEach((w, i) => {
      if (i) code.append(' ');
      // A long KEY=value word may also break after its "=": the parts get their own nowrap spans
      // with a <wbr> between them (a <wbr> inside a nowrap span would be ignored).
      w.split(/(?<==)/).forEach((part, j) => {
        if (j) code.append(document.createElement('wbr'));
        const span = document.createElement('span');
        span.className = 'cmd__w';
        span.textContent = part;
        code.append(span);
      });
    });
  });
}
