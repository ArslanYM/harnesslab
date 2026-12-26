// Build orchestrator task definitions from a declarative pipeline config:
//
//   {
//     defaults: { retry: { attempts: 3, delay: 100 } },
//     steps: [
//       { name: 'fetch', action: 'download', args: { url: '...' } },
//       { name: 'unpack', action: 'unzip', needs: ['fetch'], retry: { attempts: 1 } },
//     ],
//   }
//
// `actions` maps action names to async functions (args, ctx) => value.

import { GraphError } from './orchestrator.js';

const STEP_KEYS = new Set(['name', 'action', 'args', 'needs', 'priority', 'retry']);

export function tasksFromConfig(config, actions) {
  if (!config || !Array.isArray(config.steps)) throw new GraphError('config.steps must be an array');
  const defaults = config.defaults ?? {};
  return config.steps.map((step, i) => {
    for (const key of Object.keys(step)) {
      if (!STEP_KEYS.has(key)) throw new GraphError(`step ${i} has unknown key "${key}"`, step.name ?? null);
    }
    const action = actions[step.action];
    if (typeof action !== 'function') {
      throw new GraphError(`step "${step.name}" uses unknown action "${step.action}"`, step.name ?? null);
    }
    const args = step.args ?? {};
    const retry = step.retry || defaults.retry ? { ...defaults.retry, ...step.retry } : undefined;
    return {
      name: step.name,
      deps: step.needs ?? [],
      priority: step.priority ?? defaults.priority ?? 0,
      retry,
      run: (ctx) => action(args, ctx),
    };
  });
}
