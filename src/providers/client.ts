// Picks the transport for a model. Everything behind this speaks the same ModelClient.
import { createModelClient } from '../model.ts';
import type { ModelClient, ModelSpec } from '../types.ts';
import { createAnthropicClient } from './anthropic.ts';
import type { RetryOptions } from './retry.ts';

export function createClient(spec: ModelSpec, apiKey: string, opts: RetryOptions = {}): ModelClient {
  return spec.provider === 'anthropic' ? createAnthropicClient(spec, apiKey, opts) : createModelClient(spec, apiKey, opts);
}
