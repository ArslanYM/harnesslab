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

/** Display order and series colour for each model (colour follows the entity, never its rank). */
export const MODELS: { id: string; label: string; color: string }[] = [
  { id: 'deepseek-flash', label: 'deepseek-flash', color: 'var(--s1)' },
  { id: 'deepseek-flash-think', label: 'deepseek-flash, thinking on', color: 'var(--s2)' },
  { id: 'deepseek-v4-pro', label: 'deepseek-v4-pro', color: 'var(--s3)' },
];
export const CONFIGS = ['full', 'no-feedback', 'no-todo', 'no-repair', 'whole-edit', 'baseline'];

export function modelInfo(id: string) {
  return MODELS.find((m) => m.id === id) ?? { id, label: id, color: 'var(--dust)' };
}

export async function loadReport(): Promise<ReportData> {
  const res = await fetch(`${import.meta.env.BASE_URL}report.json`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`report.json returned ${res.status}`);
  return (await res.json()) as ReportData;
}

export const pct = (x: number) => `${Math.round(x * 100)}%`;
export const signedPts = (x: number) => {
  const v = Math.round(x * 100);
  return `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v)} pts`;
};
/** Whole percentage points with a true minus sign, for interval bounds. */
export const pts = (x: number) => {
  const v = Math.round(x * 100);
  return v < 0 ? `−${Math.abs(v)}` : String(v);
};
