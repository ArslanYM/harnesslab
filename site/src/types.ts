export interface Interval {
  mean: number;
  lo: number;
  hi: number;
}
export type StopReason = 'finish' | 'no_tool_call' | 'max_steps' | 'error';
export interface ReportRow {
  model: string;
  config: string;
  n: number;
  tasks: number;
  pass1: Interval;
  pass1Wilson: Interval;
  passHatK: number;
  deltaVsFull: Interval | null;
  usdPerTask: number;
  meanSteps: number;
  meanTokens: number;
  p50WallMs: number;
  bashEditRate: number;
  contaminated: number;
  stopReasons: Record<StopReason, number>;
}
export interface ReportData {
  generatedAt: string;
  k: number;
  rows: ReportRow[];
  perTask: Record<string, Record<string, number>>;
}

export interface ReplayCall {
  name: string;
  args: string;
  result: string;
  isError: boolean;
  diff?: { old: string; new: string };
}
export interface ReplayStep {
  step: number;
  latencyMs: number;
  prompt: number;
  cached: number;
  completion: number;
  usd: number;
  say: string;
  calls: ReplayCall[];
  feedback: { pass: number | null; fail: number | null } | null;
}
export interface ReplayData {
  task: string;
  model: string;
  config: { name: string; maxSteps: number };
  taskPrompt: string;
  steps: ReplayStep[];
  end: {
    passed: boolean;
    stopReason: string;
    steps: number;
    usd: number;
    wallMs: number;
    tokens: number;
    hiddenPassed: string[];
    hiddenFailed: string[];
  };
}

/** Display order for models; unknown models are appended in report order. */
export const MODEL_ORDER = ['deepseek-flash', 'deepseek-flash-think', 'deepseek-v4-pro'];
export const MODEL_LABEL: Record<string, string> = {
  'deepseek-flash': 'Flash',
  'deepseek-flash-think': 'Flash, thinking',
  'deepseek-v4-pro': 'V4 Pro',
};
export const CONFIGS = ['full', 'no-feedback', 'no-todo', 'no-repair', 'whole-edit', 'baseline'];
export const CONFIG_LABEL: Record<string, string> = {
  full: 'Full harness',
  'no-feedback': 'No test feedback',
  'no-todo': 'No plan tool',
  'no-repair': 'No tool repair',
  'whole-edit': 'Whole-file edits',
  baseline: 'Everything off',
};

async function getJson<T>(file: string): Promise<T> {
  const res = await fetch(`${import.meta.env.BASE_URL}${file}`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${file} returned ${res.status}`);
  return (await res.json()) as T;
}
export const loadReport = () => getJson<ReportData>('report.json');
export const loadReplay = () => getJson<ReplayData>('replay.json');

export const pct = (x: number) => `${Math.round(x * 100)}%`;
/** Whole percentage points with a true minus sign. */
export const pts = (x: number) => {
  const v = Math.round(x * 100);
  return v < 0 ? `−${Math.abs(v)}` : String(v);
};
export const signedPts = (x: number) => {
  const v = Math.round(x * 100);
  return `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v)} pts`;
};
export const usd = (x: number, digits = 4) => `$${x.toFixed(digits)}`;
export const int = (x: number) => Math.round(x).toLocaleString('en-US');

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
