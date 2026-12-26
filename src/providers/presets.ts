// What harnesslab knows about each provider and model without being told: endpoints, key variables, quirks
// and date-stamped list prices (sources: docs/research/multi-provider.md). Only verified prices go in here.
import type { Price, Quirks } from '../types.ts';

export interface Preset {
  baseURL: string;
  /** Env var with this vendor's key. Absent: no key needed. */
  keyEnv?: string;
  /** The hosts that key belongs to. It is never sent anywhere else unless a model entry names it in apiKeyEnv. */
  hosts: string[];
  quirks: Quirks;
  /** LiteLLM prefix Aider uses for this provider. */
  aider: string;
}

// Many hosted reasoning models reject or ignore temperature, so only DeepSeek keeps forwarding it.
const omit: Quirks = { temperature: 'omit' };

export const PRESETS: Record<string, Preset> = {
  deepseek: { baseURL: 'https://api.deepseek.com', keyEnv: 'DEEPSEEK_API_KEY', hosts: ['api.deepseek.com'], quirks: { temperature: 'send' }, aider: 'deepseek' },
  openai: { baseURL: 'https://api.openai.com/v1', keyEnv: 'OPENAI_API_KEY', hosts: ['api.openai.com', 'us.api.openai.com', 'eu.api.openai.com'], quirks: { ...omit, maxTokensParam: 'max_completion_tokens' }, aider: 'openai' },
  anthropic: { baseURL: 'https://api.anthropic.com', keyEnv: 'ANTHROPIC_API_KEY', hosts: ['api.anthropic.com'], quirks: omit, aider: 'anthropic' },
  // Qwen keys are bound to a region: another region needs its own baseURL (and price) in harnesslab.models.json.
  qwen: { baseURL: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', keyEnv: 'DASHSCOPE_API_KEY', hosts: ['dashscope-intl.aliyuncs.com', 'dashscope.aliyuncs.com', 'dashscope-us.aliyuncs.com'], quirks: omit, aider: 'dashscope' },
  zai: { baseURL: 'https://api.z.ai/api/paas/v4', keyEnv: 'ZAI_API_KEY', hosts: ['api.z.ai'], quirks: omit, aider: 'zai' },
  google: { baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai', keyEnv: 'GEMINI_API_KEY', hosts: ['generativelanguage.googleapis.com'], quirks: omit, aider: 'gemini' },
  openrouter: { baseURL: 'https://openrouter.ai/api/v1', keyEnv: 'OPENROUTER_API_KEY', hosts: ['openrouter.ai'], quirks: omit, aider: 'openrouter' },
  mistral: { baseURL: 'https://api.mistral.ai/v1', keyEnv: 'MISTRAL_API_KEY', hosts: ['api.mistral.ai'], quirks: omit, aider: 'mistral' },
  // Groq returns reasoning in `reasoning`, which it doesn't document as an input field: don't send it back.
  groq: { baseURL: 'https://api.groq.com/openai/v1', keyEnv: 'GROQ_API_KEY', hosts: ['api.groq.com'], quirks: { ...omit, reasoning: 'strip' }, aider: 'groq' },
  together: { baseURL: 'https://api.together.ai/v1', keyEnv: 'TOGETHER_API_KEY', hosts: ['api.together.ai', 'api.together.xyz'], quirks: omit, aider: 'together_ai' },
  ollama: { baseURL: 'http://localhost:11434/v1', hosts: ['localhost', '127.0.0.1'], quirks: omit, aider: 'ollama_chat' },
};

/** The day the built-in prices were checked against the providers' own pages. */
export const PRICES_CHECKED = '2026-12-26';

export interface KnownModel {
  extraBody?: Record<string, unknown>;
  quirks?: Quirks;
  /** List prices; `from` (a date) marks an announced change. The last one that has started applies. */
  prices?: Array<{ from?: string; price: Price; note?: string }>;
}

// DeepSeek: PEAK prices (DECISIONS.md D1).
export const DEEPSEEK_FLASH_PRICE: Price = { inputHit: 0.006, inputMiss: 0.30, output: 1.20 };
export const DEEPSEEK_PRO_PRICE: Price = { inputHit: 0.044, inputMiss: 1.32, output: 3.96 };

// OpenAI's Chat Completions only does function calling on these with reasoning off.
const NO_REASONING: KnownModel = { extraBody: { reasoning_effort: 'none' } };

/** Keyed "provider/model-id". */
export const KNOWN_MODELS: Record<string, KnownModel> = {
  'deepseek/deepseek-flash': { prices: [{ price: DEEPSEEK_FLASH_PRICE }] },
  'deepseek/deepseek-v4-pro': { prices: [{ price: DEEPSEEK_PRO_PRICE }] },
  'openai/gpt-6-luna': {
    ...NO_REASONING,
    prices: [{ price: { inputHit: 0.01, inputMiss: 0.10, output: 0.50, cacheWrite: 0.125, tiers: [{ above: 272_000, inputHit: 0.02, inputMiss: 0.20, output: 0.75, cacheWrite: 0.25 }] } }],
  },
  'openai/gpt-5.6-luna': NO_REASONING,
  'anthropic/claude-haiku-5-5': {
    prices: [{ price: { inputHit: 0.01, inputMiss: 0.10, output: 0.50, cacheWrite: 0.125, tiers: [{ above: 100_000, inputHit: 0.05, inputMiss: 0.50, output: 2.50, cacheWrite: 0.625 }] } }],
  },
  'qwen/qwen3.8-flash': {
    prices: [{ price: { inputHit: 0.15, inputMiss: 0.15, output: 0.47 }, note: 'cached price unpublished: cache hits billed as input' }],
  },
  'zai/glm-5.3-flash': { prices: [{ price: { inputHit: 0.03, inputMiss: 0.15, output: 0.50 } }] },
  'google/gemini-2.5-flash-lite': { quirks: { thinking: false }, prices: [{ price: { inputHit: 0.01, inputMiss: 0.10, output: 0.40 } }] },
  'google/gemini-3.8-flash': {
    prices: [
      { price: { inputHit: 0.075, inputMiss: 0.75, output: 3.75 }, note: 'doubles on 2027-01-01' },
      { from: '2027-01-01', price: { inputHit: 0.15, inputMiss: 1.50, output: 7.50 } },
    ],
  },
  'mistral/mistral-small-2603': {
    quirks: { thinking: false }, // reasoning is opt-in (reasoning_effort)
    prices: [{ price: { inputHit: 0.15, inputMiss: 0.15, output: 0.60 }, note: 'no cached price listed: cache hits billed as input' }],
  },
};

export const LOCAL_HOSTS = ['localhost', '127.0.0.1'];
