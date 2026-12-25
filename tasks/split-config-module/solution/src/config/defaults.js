export const DEFAULTS = Object.freeze({
  port: 3000,
  host: 'localhost',
  logLevel: 'info',
  debug: false,
  allowedOrigins: Object.freeze([]),
  db: Object.freeze({ url: 'postgres://localhost/app', poolSize: 5 }),
});
