import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig, ConfigError } from '../src/config.js';

test('defaults', () => {
  const c = loadConfig();
  assert.equal(c.port, 3000);
  assert.equal(c.db.poolSize, 5);
});

test('env overrides defaults', () => {
  const c = loadConfig({ env: { APP_PORT: '8080', APP_DEBUG: 'yes' } });
  assert.equal(c.port, 8080);
  assert.equal(c.debug, true);
});

test('invalid port throws ConfigError', () => {
  assert.throws(() => loadConfig({ env: { APP_PORT: '70000' } }), ConfigError);
});
