import {
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderer,
} from 'three';
import { fragmentShader, vertexShader } from './shader';

export interface BlackHoleHandle {
  setScroll(progress: number): void;
  dispose(): void;
}

interface Options {
  canvas: HTMLCanvasElement;
  /** Element whose visibility decides whether we render at all. */
  observe: HTMLElement;
  /** Called once the first frame is on screen. */
  onReady?: () => void;
  /** Keep the drawing buffer so a frame can be captured (used for the still). */
  capture?: boolean;
}

// Frame budget: anything slower than this (rAF delta, averaged) drops resolution.
const SLOW_MS = 20;
const FAST_MS = 17.5;
const MIN_SCALE = 0.3;

export function startBlackHole({ canvas, observe, onReady, capture = false }: Options): BlackHoleHandle {
  const renderer = new WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: capture,
  });
  renderer.setClearColor(0x000000, 1);

  const uniforms = {
    uResolution: { value: new Vector2(1, 1) },
    uTime: { value: 0 },
    uScroll: { value: 0 },
    uCenter: { value: new Vector2(0, 0) },
    uScale: { value: 1 },
  };

  const material = new ShaderMaterial({ vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false });
  const scene = new Scene();
  scene.add(new Mesh(new PlaneGeometry(2, 2), material));
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  // Resolution is a fraction of the CSS size; the ceiling depends on the screen.
  // Capture mode renders a fixed, sharp frame for the static fallback image.
  const maxScale = capture ? 2 : Math.min(window.devicePixelRatio || 1, 1.5);
  let scale = capture ? 2 : Math.min(1, maxScale);
  let cssW = 0;
  let cssH = 0;

  function layout() {
    const rect = canvas.getBoundingClientRect();
    cssW = Math.max(1, Math.round(rect.width));
    cssH = Math.max(1, Math.round(rect.height));
    applyScale();
    const aspect = cssW / cssH;
    // Wide screens: hole sits to the right of the headline. Narrow: centred, high.
    if (aspect > 1.15) {
      uniforms.uCenter.value.set(Math.min(0.5, aspect * 0.5 - 0.36), 0.1);
      uniforms.uScale.value = 0.6;
    } else {
      uniforms.uCenter.value.set(0, 0.24);
      uniforms.uScale.value = Math.max(0.42, aspect * 0.62);
    }
  }

  function applyScale() {
    renderer.setPixelRatio(scale);
    renderer.setSize(cssW, cssH, false);
    const buf = renderer.getDrawingBufferSize(new Vector2());
    uniforms.uResolution.value.copy(buf);
  }

  const ro = new ResizeObserver(layout);
  ro.observe(canvas);
  layout();

  // ---- adaptive resolution ----
  let frameAvg = 16.7;
  let lastTs = 0;
  let cooldownUntil = 0;
  let fastFrames = 0;

  function adapt(ts: number, dt: number) {
    // Ignore huge gaps (tab switch, first frame).
    if (dt <= 0 || dt > 250) return;
    frameAvg += (dt - frameAvg) * 0.08;
    if (ts < cooldownUntil) return;
    if (frameAvg > SLOW_MS && scale > MIN_SCALE) {
      scale = Math.max(MIN_SCALE, scale * 0.8);
      applyScale();
      cooldownUntil = ts + 700;
      fastFrames = 0;
      frameAvg = 16.7;
    } else if (frameAvg < FAST_MS && scale < maxScale) {
      if (++fastFrames > 180) {
        scale = Math.min(maxScale, scale * 1.1);
        applyScale();
        cooldownUntil = ts + 3000;
        fastFrames = 0;
      }
    } else {
      fastFrames = 0;
    }
  }

  // ---- run / pause ----
  let raf = 0;
  let visible = true;
  let inView = true;
  let time = 0;
  let ready = false;

  function frame(ts: number) {
    raf = 0;
    const dt = lastTs ? ts - lastTs : 0;
    lastTs = ts;
    time += Math.min(dt, 50) / 1000;
    uniforms.uTime.value = time;
    renderer.render(scene, camera);
    if (!ready) {
      ready = true;
      onReady?.();
    }
    if (!capture) adapt(ts, dt);
    schedule();
  }

  function schedule() {
    if (!raf && visible && inView) raf = requestAnimationFrame(frame);
  }

  function pause() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    lastTs = 0;
  }

  const io = new IntersectionObserver(
    ([entry]) => {
      inView = entry.isIntersecting;
      inView ? schedule() : pause();
    },
    { threshold: 0 },
  );
  io.observe(observe);

  const onVis = () => {
    visible = document.visibilityState === 'visible';
    visible ? schedule() : pause();
  };
  document.addEventListener('visibilitychange', onVis);

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    pause();
  });

  schedule();

  return {
    setScroll(p: number) {
      uniforms.uScroll.value = p;
    },
    dispose() {
      pause();
      io.disconnect();
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      material.dispose();
      renderer.dispose();
    },
  };
}
