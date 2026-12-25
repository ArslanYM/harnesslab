export function initCopyButtons(live: HTMLElement | null) {
  document.querySelectorAll<HTMLButtonElement>('[data-copy]').forEach((btn) => {
    const code = btn.parentElement?.querySelector('code');
    if (!code) return;
    const text = code.textContent?.trim() ?? '';
    btn.setAttribute('aria-label', `Copy command: ${text}`);
    let timer = 0;
    btn.addEventListener('click', async () => {
      let ok = true;
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        ok = fallbackCopy(text);
      }
      btn.textContent = ok ? 'Copied' : 'Press ⌘C';
      btn.classList.toggle('is-done', ok);
      if (live) live.textContent = ok ? 'Command copied to clipboard' : 'Copy failed. Select the command and copy it manually.';
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        btn.textContent = 'Copy';
        btn.classList.remove('is-done');
      }, 1800);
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
