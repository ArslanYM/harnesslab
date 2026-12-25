// Application configuration: defaults, environment parsing and validation.
// This file has grown too big; everything lives here for now.

// ---------------------------------------------------------------- defaults

const DEFAULTS = Object.freeze({
  port: 3000,
  host: 'localhost',
  logLevel: 'info',
  debug: false,
  allowedOrigins: Object.freeze([]),
  db: Object.freeze({ url: 'postgres://localhost/app', poolSize: 5 }),
});

// ---------------------------------------------------------------- errors

export class ConfigError extends Error {
  constructor(message, key) {
    super(message);
    this.name = 'ConfigError';
    this.key = key;
  }
}

// ---------------------------------------------------------------- env parsing

const TRUE_WORDS = ['true', '1', 'yes', 'on'];
const FALSE_WORDS = ['false', '0', 'no', 'off'];

function parseBool(value, name) {
  const v = String(value).trim().toLowerCase();
  if (TRUE_WORDS.includes(v)) return true;
  if (FALSE_WORDS.includes(v)) return false;
  throw new ConfigError(`Invalid boolean for ${name}: "${value}"`, name);
}

function parseInteger(value, name) {
  const v = String(value).trim();
  if (!/^-?\d+$/.test(v)) {
    throw new ConfigError(`Invalid integer for ${name}: "${value}"`, name);
  }
  return Number(v);
}

function parseList(value) {
  return String(value)
    .split(',')
    .map(s => s.trim())
    .filter(s => s !== '');
}

function readEnv(env) {
  const out = {};
  if (env.APP_PORT !== undefined) out.port = parseInteger(env.APP_PORT, 'APP_PORT');
  if (env.APP_HOST !== undefined) out.host = env.APP_HOST.trim();
  if (env.APP_LOG_LEVEL !== undefined) out.logLevel = env.APP_LOG_LEVEL.trim().toLowerCase();
  if (env.APP_DEBUG !== undefined) out.debug = parseBool(env.APP_DEBUG, 'APP_DEBUG');
  if (env.APP_ALLOWED_ORIGINS !== undefined) out.allowedOrigins = parseList(env.APP_ALLOWED_ORIGINS);
  const db = {};
  if (env.DATABASE_URL !== undefined) db.url = env.DATABASE_URL.trim();
  if (env.DB_POOL_SIZE !== undefined) db.poolSize = parseInteger(env.DB_POOL_SIZE, 'DB_POOL_SIZE');
  if (Object.keys(db).length > 0) out.db = db;
  return out;
}

// ---------------------------------------------------------------- validation

const LOG_LEVELS = ['debug', 'info', 'warn', 'error'];

function validateConfig(config) {
  if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) {
    throw new ConfigError('port must be an integer between 1 and 65535', 'port');
  }
  if (typeof config.host !== 'string' || config.host === '') {
    throw new ConfigError('host must be a non-empty string', 'host');
  }
  if (!LOG_LEVELS.includes(config.logLevel)) {
    throw new ConfigError(`logLevel must be one of ${LOG_LEVELS.join(', ')}`, 'logLevel');
  }
  if (typeof config.debug !== 'boolean') {
    throw new ConfigError('debug must be a boolean', 'debug');
  }
  if (!Array.isArray(config.allowedOrigins)) {
    throw new ConfigError('allowedOrigins must be an array', 'allowedOrigins');
  }
  if (typeof config.db.url !== 'string' || !/^postgres(ql)?:\/\//.test(config.db.url)) {
    throw new ConfigError('db.url must be a postgres:// URL', 'db.url');
  }
  if (!Number.isInteger(config.db.poolSize) || config.db.poolSize < 1) {
    throw new ConfigError('db.poolSize must be a positive integer', 'db.poolSize');
  }
  return config;
}

// ---------------------------------------------------------------- loading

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
