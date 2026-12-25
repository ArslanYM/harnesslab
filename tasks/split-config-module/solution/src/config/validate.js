export class ConfigError extends Error {
  constructor(message, key) {
    super(message);
    this.name = 'ConfigError';
    this.key = key;
  }
}

const LOG_LEVELS = ['debug', 'info', 'warn', 'error'];

export function validateConfig(config) {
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
