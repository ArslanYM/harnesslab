// Models, prices and the default harness configs. Prices: see DECISIONS.md D1 (PEAK, USD per 1M tokens, checked 2026-12-26).
import type { HarnessConfig, ModelSpec } from './src/types.ts';

const DEEPSEEK = 'https://api.deepseek.com';
const FLASH_PRICE = { inputHit: 0.006, inputMiss: 0.30, output: 1.20 };
const PRO_PRICE = { inputHit: 0.044, inputMiss: 1.32, output: 3.96 };

export const MODELS: ModelSpec[] = [
  { label: 'deepseek-flash', id: 'deepseek-flash', baseURL: DEEPSEEK, extraBody: { thinking: { type: 'disabled' } }, price: FLASH_PRICE },
  { label: 'deepseek-flash-think', id: 'deepseek-flash', baseURL: DEEPSEEK, extraBody: { thinking: { type: 'enabled' } }, price: FLASH_PRICE },
  { label: 'deepseek-v4-pro', id: 'deepseek-v4-pro', baseURL: DEEPSEEK, price: PRO_PRICE },
];

const base = { maxSteps: 25 };
export const DEFAULT_CONFIGS: HarnessConfig[] = [
  { name: 'full',        edit: 'search-replace', testFeedback: true,  todo: true,  toolRepair: true,  ...base },
  { name: 'no-feedback', edit: 'search-replace', testFeedback: false, todo: true,  toolRepair: true,  ...base },
  { name: 'no-todo',     edit: 'search-replace', testFeedback: true,  todo: false, toolRepair: true,  ...base },
  { name: 'no-repair',   edit: 'search-replace', testFeedback: true,  todo: true,  toolRepair: false, ...base },
  { name: 'whole-edit',  edit: 'whole',          testFeedback: true,  todo: true,  toolRepair: true,  ...base },
  { name: 'baseline',    edit: 'whole',          testFeedback: false, todo: false, toolRepair: false, ...base },
];

export function findModel(label: string): ModelSpec {
  const m = MODELS.find(x => x.label === label);
  if (!m) throw new Error(`unknown model "${label}". Known: ${MODELS.map(x => x.label).join(', ')}`);
  return m;
}
export function findConfig(name: string): HarnessConfig {
  const c = DEFAULT_CONFIGS.find(x => x.name === name);
  if (!c) throw new Error(`unknown config "${name}". Known: ${DEFAULT_CONFIGS.map(x => x.name).join(', ')}`);
  return c;
}
