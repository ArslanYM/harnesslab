// Application configuration loader. The pieces live in ./config/.
import { DEFAULTS } from './config/defaults.js';
import { readEnv } from './config/env.js';
import { validateConfig, ConfigError } from './config/validate.js';

export { ConfigError };

function deepFreeze(obj) {
  for (const value of Object.values(obj)) {
    if (value && typeof value === 'object') deepFreeze(value);
  }
  return Object.freeze(obj);
}

// Precedence: defaults < env < overrides. `db` is merged key by key.
export function loadConfig({ env = {}, overrides = {} } = {}) {
  const fromEnv = readEnv(env);
  const config = {
    ...DEFAULTS,
    ...fromEnv,
    ...overrides,
    allowedOrigins: [...(overrides.allowedOrigins ?? fromEnv.allowedOrigins ?? DEFAULTS.allowedOrigins)],
    db: { ...DEFAULTS.db, ...fromEnv.db, ...overrides.db },
  };
  return deepFreeze(validateConfig(config));
}
