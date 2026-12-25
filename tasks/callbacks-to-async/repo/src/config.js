// Application settings. Not related to storage.
export const config = Object.freeze({
  currency: 'USD',
  sessionTtlMinutes: 30,
  maxCartItems: 50,
});

export function describeConfig(cfg = config) {
  return `currency=${cfg.currency} ttl=${cfg.sessionTtlMinutes}m maxCart=${cfg.maxCartItems}`;
}
