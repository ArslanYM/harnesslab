// The hero: a real agent run replayed from its trace. Plays once when it scrolls
// into view, then the reader can pause, change speed, scrub or click a step.
import { esc, int, usd, type ReplayCall, type ReplayData, type ReplayStep } from './types';

const TOOL_COLOR: Record<string, string> = {
  read_file: 'var(--blue)',
  list_files: 'var(--blue)',
  bash: 'var(--sage)',
  edit_file: 'var(--amber)',
  write_file: 'var(--amber)',
  todo_write: 'var(--lilac)',
  finish: 'var(--paper)',
};
const toolColor = (name: string) => TOOL_COLOR[name] ?? 'var(--dust)';

const SPEEDS = [1, 2, 4];

function inlineCode(s: string): string {
  return esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');
}

function lineCount(s: string) {
  return s ? s.split('\n').length : 0;
}

function callHtml(c: ReplayCall): string {
  const color = toolColor(c.name);
  let body = '';
  if (c.name === 'todo_write') {
    const items = c.args
      .split('\n')
      .map((l) => l.replace(/^- /, ''))
      .filter(Boolean)
      .map((l) => `<li>${esc(l)}</li>`)
      .join('');
    body = `<ul class="call__plan">${items}</ul>`;
  } else if (c.name === 'finish') {
    body = `<p class="call__summary">${inlineCode(c.args)}</p>`;
  } else {
    body = `<code class="call__args">${esc(c.args)}</code>`;
  }
  let diff = '';
  if (c.diff) {
    const del = c.diff.old.split('\n').map((l) => `<span class="del">${esc(l) || ' '}</span>`).join('');
    const add = c.diff.new.split('\n').map((l) => `<span class="add">${esc(l) || ' '}</span>`).join('');
    diff = `<pre class="diff">${del}${add}</pre>`;
  }
  let out = '';
  if (c.result && c.name !== 'finish' && c.name !== 'todo_write' && !c.diff) {
    const n = lineCount(c.result);
    const label = c.isError ? 'Error output' : n > 1 ? `Output, ${n} lines` : 'Output';
    out = `<details class="call__out${c.isError ? ' is-err' : ''}"><summary>${label}</summary><pre>${esc(c.result)}</pre></details>`;
  } else if (c.diff && c.result) {
    out = `<p class="call__ok">${esc(c.result)}</p>`;
  }
  return `<div class="call" style="--c:${color}"><p class="call__tool">${esc(c.name)}</p>${body}${diff}${out}</div>`;
}

function stepHead(s: ReplayStep): string {
  const n = String(s.step).padStart(2, '0');
  const secs = (s.latencyMs / 1000).toFixed(1);
  return `<div class="ev__head"><span class="ev__n">${n}</span><span class="ev__meta"><span>${secs} s</span><span>${int(
    s.prompt + s.completion,
  )} tokens</span><span>${usd(s.usd, 5)}</span></span></div>`;
}

function stepBody(s: ReplayStep): string {
  const say = s.say ? `<p class="ev__say">${inlineCode(s.say)}</p>` : '';
  const calls = s.calls.map(callHtml).join('');
  let fb = '';
  if (s.feedback && s.feedback.pass !== null) {
    const ok = !s.feedback.fail;
    fb = `<p class="fb ${ok ? 'fb--pass' : 'fb--fail'}">Harness ran the visible tests: ${s.feedback.pass} passed, ${
      s.feedback.fail ?? 0
    } failed</p>`;
  }
  return say + calls + fb;
}

export function initReplay(data: ReplayData, opts: { reduced: boolean; live: HTMLElement | null }) {
  const root = document.querySelector<HTMLElement>('[data-player]');
  if (!root) return;
  const $ = <T extends Element>(sel: string) => root.querySelector<T>(sel)!;
  const log = $<HTMLOListElement>('[data-p-log]');
  const track = $<HTMLElement>('[data-p-track]');
  const scrub = $<HTMLInputElement>('[data-p-scrub]');
  const playBtn = $<HTMLButtonElement>('[data-p-play]');
  const speedBtn = $<HTMLButtonElement>('[data-p-speed]');
  const mStep = $<HTMLElement>('[data-m-step]');
  const mTokens = $<HTMLElement>('[data-m-tokens]');
  const mUsd = $<HTMLElement>('[data-m-usd]');
  const mGrade = $<HTMLElement>('[data-m-grade]');

  const steps = data.steps;
  const N = steps.length;
  const max = data.config.maxSteps;
  $<HTMLElement>('[data-p-task]').textContent = data.task;
  $<HTMLElement>('[data-p-who]').textContent = `${data.model}, ${data.config.name} harness`;
  $<HTMLElement>('[data-p-prompt]').textContent = data.taskPrompt;
  scrub.max = String(N + 1);

  // Cumulative totals after each step.
  const cumTok: number[] = [0];
  const cumUsd: number[] = [0];
  steps.forEach((s, i) => {
    cumTok.push(cumTok[i] + s.prompt + s.completion);
    cumUsd.push(cumUsd[i] + s.usd);
  });

  // Timeline segments: width follows model latency, colour follows the first tool.
  track.innerHTML = steps
    .map((s, i) => {
      const color = toolColor(s.calls[0]?.name ?? '');
      return `<button type="button" class="seg-step" tabindex="-1" style="flex-grow:${s.latencyMs};--c:${color}" data-seg="${i}" aria-label="Jump to step ${s.step}"></button>`;
    })
    .join('') + `<span class="seg-grade" data-seg="${N}" aria-hidden="true"></span>`;
  const segs = Array.from(track.querySelectorAll<HTMLElement>('[data-seg]'));

  // ---------- meters ----------
  let tokShown = 0;
  let usdShown = 0;
  let meterRaf = 0;
  function setMeters(pos: number, animate: boolean) {
    const done = Math.min(pos, N);
    mStep.textContent = `${Math.min(pos === 0 ? 0 : pos, N)} of ${max}`;
    const tTok = cumTok[done];
    const tUsd = cumUsd[done];
    cancelAnimationFrame(meterRaf);
    if (!animate) {
      tokShown = tTok;
      usdShown = tUsd;
      mTokens.textContent = int(tTok);
      mUsd.textContent = usd(tUsd);
      return;
    }
    const fromTok = tokShown;
    const fromUsd = usdShown;
    const t0 = performance.now();
    const dur = 520 / speed;
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - p, 3);
      tokShown = fromTok + (tTok - fromTok) * e;
      usdShown = fromUsd + (tUsd - fromUsd) * e;
      mTokens.textContent = int(tokShown);
      mUsd.textContent = usd(usdShown);
      if (p < 1) meterRaf = requestAnimationFrame(tick);
    };
    meterRaf = requestAnimationFrame(tick);
  }

  function setGrade(state: 'idle' | 'running' | 'done') {
    mGrade.classList.remove('is-pass', 'is-fail', 'is-running');
    if (state === 'idle') mGrade.textContent = 'not run yet';
    if (state === 'running') {
      mGrade.textContent = 'running';
      mGrade.classList.add('is-running');
    }
    if (state === 'done') {
      const p = data.end.hiddenPassed.length;
      const total = p + data.end.hiddenFailed.length;
      mGrade.textContent = `${p} of ${total} passed`;
      mGrade.classList.add(data.end.passed ? 'is-pass' : 'is-fail');
    }
  }

  function setSegments(pos: number, now: number | null) {
    segs.forEach((s, i) => {
      s.classList.toggle('is-done', i < pos);
      s.classList.toggle('is-now', i === now);
    });
    scrub.value = String(pos);
    scrub.setAttribute('aria-valuetext', pos > N ? 'Graded' : `Step ${pos} of ${N}`);
  }

  // ---------- log ----------
  let stick = true;
  log.addEventListener('scroll', () => {
    stick = log.scrollHeight - log.scrollTop - log.clientHeight < 48;
  });
  const scrollDown = (smooth: boolean) => {
    if (!stick) return;
    log.scrollTo({ top: log.scrollHeight, behavior: smooth && !opts.reduced ? 'smooth' : 'auto' });
  };

  function verdictHtml(): string {
    const e = data.end;
    const total = e.hiddenPassed.length + e.hiddenFailed.length;
    const items = [
      ...e.hiddenPassed.map((t) => `<li class="ok">${esc(t)}</li>`),
      ...e.hiddenFailed.map((t) => `<li class="no">${esc(t)}</li>`),
    ].join('');
    return `<p class="verdict__title">${e.passed ? 'Passed' : 'Failed'}: ${e.hiddenPassed.length} of ${total} hidden tests</p>
      <ul class="verdict__tests">${items}</ul>
      <p class="verdict__sum">${e.steps} steps, ${int(e.tokens)} tokens, ${usd(e.usd)} and ${(e.wallMs / 1000).toFixed(
        1,
      )} seconds, graded in a fresh folder the agent never saw.</p>`;
  }

  function renderStatic(pos: number) {
    const parts = steps.slice(0, Math.min(pos, N)).map((s) => `<li class="ev">${stepHead(s)}${stepBody(s)}</li>`);
    if (pos > N) parts.push(`<li class="ev ev--verdict ${data.end.passed ? 'is-pass' : 'is-fail'}">${verdictHtml()}</li>`);
    log.innerHTML = parts.join('') || `<li class="ev ev--empty">Press play to replay the run.</li>`;
    stick = true;
    scrollDown(false);
    setSegments(pos, null);
    setMeters(pos, false);
    setGrade(pos > N ? 'done' : 'idle');
  }

  // ---------- playback ----------
  let pos = 0; // completed steps; N + 1 means graded
  let playing = false;
  let timer = 0;
  let speed = 1;

  const wait = (ms: number, fn: () => void) => {
    timer = window.setTimeout(fn, ms / speed);
  };

  function setPlaying(on: boolean) {
    playing = on;
    root!.classList.toggle('is-playing', on);
    playBtn.setAttribute('aria-label', on ? 'Pause replay' : pos > N ? 'Replay again' : 'Play replay');
    if (!on) window.clearTimeout(timer);
  }

  function advance() {
    if (!playing) return;
    if (pos === N) {
      // Grading phase.
      const li = document.createElement('li');
      li.className = 'ev ev--grading';
      li.innerHTML = `<p class="ev__think">Copying the result to a fresh folder and running ${
        data.end.hiddenPassed.length + data.end.hiddenFailed.length
      } hidden tests<span class="bar" style="animation-duration:${1100 / speed}ms"></span></p>`;
      log.querySelector('.ev--empty')?.remove();
      log.appendChild(li);
      scrollDown(true);
      setGrade('running');
      setSegments(pos, N);
      wait(1100, () => {
        li.className = `ev ev--verdict ${data.end.passed ? 'is-pass' : 'is-fail'} is-new`;
        li.innerHTML = verdictHtml();
        pos = N + 1;
        setSegments(pos, null);
        setGrade('done');
        scrollDown(true);
        if (opts.live) opts.live.textContent = `Replay finished. ${li.querySelector('.verdict__title')?.textContent ?? ''}`;
        setPlaying(false);
      });
      return;
    }
    const s = steps[pos];
    const li = document.createElement('li');
    li.className = 'ev is-thinking';
    const thinkMs = Math.min(2200, Math.max(500, s.latencyMs * 0.75));
    li.innerHTML = `${stepHead(s)}<p class="ev__think">Model is thinking<span class="bar" style="animation-duration:${
      thinkMs / speed
    }ms"></span></p>`;
    log.querySelector('.ev--empty')?.remove();
    log.appendChild(li);
    scrollDown(true);
    setSegments(pos, pos);
    mStep.textContent = `${pos + 1} of ${max}`;
    wait(thinkMs, () => {
      li.className = 'ev is-new';
      li.innerHTML = stepHead(s) + stepBody(s);
      pos += 1;
      setSegments(pos, pos - 1);
      setMeters(pos, true);
      scrollDown(true);
      const reading = 900 + 260 * s.calls.length + Math.min(1400, s.say.length * 9);
      wait(reading, advance);
    });
  }

  function play() {
    if (pos > N) {
      pos = 0;
      renderStatic(0);
      log.innerHTML = '';
    }
    setPlaying(true);
    advance();
  }

  function jump(to: number) {
    setPlaying(false);
    pos = Math.max(0, Math.min(N + 1, to));
    renderStatic(pos);
    playBtn.setAttribute('aria-label', pos > N ? 'Replay again' : 'Play replay');
  }

  playBtn.addEventListener('click', () => (playing ? setPlaying(false) : play()));
  speedBtn.addEventListener('click', () => {
    speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    speedBtn.textContent = `${speed}×`;
    speedBtn.setAttribute('aria-label', `Playback speed, ${speed} times`);
  });
  scrub.addEventListener('input', () => jump(Number(scrub.value)));
  track.addEventListener('click', (e) => {
    const seg = (e.target as HTMLElement).closest<HTMLElement>('[data-seg]');
    if (seg) jump(Number(seg.dataset.seg) + 1);
  });

  if (opts.reduced) {
    jump(N + 1);
    return;
  }
  renderStatic(0);
  let started = false;
  const io = new IntersectionObserver(
    ([e]) => {
      if (e.isIntersecting && !started) {
        started = true;
        io.disconnect();
        window.setTimeout(play, 500);
      }
    },
    { threshold: 0.35 },
  );
  io.observe(root);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && playing) setPlaying(false);
  });
}
