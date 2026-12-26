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
