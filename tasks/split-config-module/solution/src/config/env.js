import { ConfigError } from './validate.js';

const TRUE_WORDS = ['true', '1', 'yes', 'on'];
const FALSE_WORDS = ['false', '0', 'no', 'off'];

export function parseBool(value, name) {
  const v = String(value).trim().toLowerCase();
  if (TRUE_WORDS.includes(v)) return true;
  if (FALSE_WORDS.includes(v)) return false;
  throw new ConfigError(`Invalid boolean for ${name}: "${value}"`, name);
}

export function parseInteger(value, name) {
  const v = String(value).trim();
  if (!/^-?\d+$/.test(v)) {
    throw new ConfigError(`Invalid integer for ${name}: "${value}"`, name);
  }
  return Number(v);
}

export function parseList(value) {
  return String(value)
    .split(',')
    .map(s => s.trim())
    .filter(s => s !== '');
}

export function readEnv(env) {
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
