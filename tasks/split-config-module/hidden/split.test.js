import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, ConfigError } from '../src/config.js';
import { DEFAULTS } from '../src/config/defaults.js';
import { parseBool, parseInteger, parseList, readEnv } from '../src/config/env.js';
import { ConfigError as ValidateConfigError, validateConfig } from '../src/config/validate.js';

const BASE = {
  port: 3000,
  host: 'localhost',
  logLevel: 'info',
  debug: false,
  allowedOrigins: [],
  db: { url: 'postgres://localhost/app', poolSize: 5 },
};

test('DEFAULTS has the same values and is frozen', () => {
  assert.deepEqual(DEFAULTS, BASE);
  assert.ok(Object.isFrozen(DEFAULTS));
  assert.ok(Object.isFrozen(DEFAULTS.db));
});

test('ConfigError is one shared class', () => {
  assert.equal(ConfigError, ValidateConfigError);
  const e = new ConfigError('boom', 'k');
  assert.ok(e instanceof Error);
  assert.equal(e.name, 'ConfigError');
  assert.equal(e.key, 'k');
});

test('env parsers keep their behaviour', () => {
  assert.equal(parseBool(' YES ', 'X'), true);
  assert.equal(parseBool('off', 'X'), false);
  assert.throws(() => parseBool('maybe', 'APP_DEBUG'), err =>
    err instanceof ConfigError && err.message === 'Invalid boolean for APP_DEBUG: "maybe"' && err.key === 'APP_DEBUG');
  assert.equal(parseInteger(' -42 ', 'N'), -42);
  assert.throws(() => parseInteger('4.2', 'APP_PORT'), err =>
    err instanceof ConfigError && err.message === 'Invalid integer for APP_PORT: "4.2"');
  assert.deepEqual(parseList(' a, ,b ,c,'), ['a', 'b', 'c']);
});

test('readEnv returns only the keys present', () => {
  assert.deepEqual(readEnv({}), {});
  assert.deepEqual(readEnv({ APP_PORT: '8080', APP_LOG_LEVEL: ' WARN ', OTHER: 'x' }), { port: 8080, logLevel: 'warn' });
  assert.deepEqual(readEnv({ DB_POOL_SIZE: '10' }), { db: { poolSize: 10 } });
  assert.deepEqual(readEnv({ APP_ALLOWED_ORIGINS: 'https://a.test, https://b.test' }), {
    allowedOrigins: ['https://a.test', 'https://b.test'],
  });
});

test('validateConfig returns valid config and throws ConfigError with key', () => {
  const cfg = structuredClone(BASE);
  assert.equal(validateConfig(cfg), cfg);
  assert.throws(() => validateConfig({ ...BASE, logLevel: 'loud' }), err =>
    err instanceof ConfigError && err.key === 'logLevel' && err.message === 'logLevel must be one of debug, info, warn, error');
  assert.throws(() => validateConfig({ ...BASE, db: { url: 'mysql://x', poolSize: 1 } }), err =>
    err instanceof ConfigError && err.key === 'db.url');
});

test('loadConfig: defaults < env < overrides, db merged per key, deep frozen', () => {
  const c = loadConfig({
    env: { APP_PORT: '8080', DATABASE_URL: 'postgresql://db/prod', APP_DEBUG: '1' },
    overrides: { port: 9090, db: { poolSize: 20 } },
  });
  assert.deepEqual(c, {
    ...BASE,
    port: 9090,
    debug: true,
    db: { url: 'postgresql://db/prod', poolSize: 20 },
  });
  assert.ok(Object.isFrozen(c));
  assert.ok(Object.isFrozen(c.db));
  assert.ok(Object.isFrozen(c.allowedOrigins));
  assert.deepEqual(loadConfig(), BASE);
});

test('loadConfig errors are unchanged', () => {
  assert.throws(() => loadConfig({ env: { APP_PORT: '0' } }), err =>
    err instanceof ConfigError && err.key === 'port' && err.message === 'port must be an integer between 1 and 65535');
  assert.throws(() => loadConfig({ env: { DB_POOL_SIZE: 'x' } }), err =>
    err instanceof ValidateConfigError && err.key === 'DB_POOL_SIZE');
  assert.throws(() => loadConfig({ overrides: { host: '' } }), { message: 'host must be a non-empty string' });
});

test('src/config.js no longer defines the moved pieces itself', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../src/config.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /class\s+ConfigError\b/);
  assert.doesNotMatch(src, /function\s+(parseBool|parseInteger|parseList|readEnv|validateConfig)\b/);
  assert.doesNotMatch(src, /port:\s*3000/);
  for (const f of ['defaults', 'env', 'validate']) {
    const mod = await readFile(new URL(`../src/config/${f}.js`, import.meta.url), 'utf8');
    assert.doesNotMatch(mod, /from\s+['"]\.\.\/config(\.js)?['"]/);
  }
});
