import { loadConfig } from './config.js';

// Describes where the server will listen. Used by the start script.
export function describeServer(env) {
  const cfg = loadConfig({ env });
  return `listening on http://${cfg.host}:${cfg.port}${cfg.debug ? ' (debug)' : ''}`;
}
