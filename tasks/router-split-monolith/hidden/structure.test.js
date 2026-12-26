import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as app from '../src/app.js';
import * as errors from '../src/core/errors.js';
import * as path from '../src/core/path.js';
import * as composeMod from '../src/core/compose.js';
import * as request from '../src/core/request.js';
import * as reply from '../src/core/reply.js';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('app.js re-exports the very same bindings from src/core/*', () => {
  assert.equal(typeof app.createApp, 'function');
  assert.equal(app.STATUS_CODES, errors.STATUS_CODES);
  assert.equal(app.HttpError, errors.HttpError);
  assert.equal(app.RouteError, errors.RouteError);
  assert.equal(app.compilePath, path.compilePath);
  assert.equal(app.matchPath, path.matchPath);
  assert.equal(app.compose, composeMod.compose);
  assert.equal(app.parseRequest, request.parseRequest);
  assert.equal(app.createReply, reply.createReply);
  assert.equal(app.finalizeReply, reply.finalizeReply);
  assert.equal(typeof errors.toHttpError, 'function');
  assert.equal(typeof path.compareRoutes, 'function');
  assert.equal(typeof request.parseQuery, 'function');
  assert.deepEqual(request.KNOWN_METHODS, ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);
});

test('app.js no longer defines the moved code, and core modules do not import app.js', () => {
  const src = read('../src/app.js');
  for (const needle of [
    /class\s+HttpError/,
    /class\s+RouteError/,
    /STATUS_CODES\s*=/,
    /function\s+compilePath/,
    /function\s+matchPath/,
    /function\s+compareRoutes/,
    /function\s+compose\b/,
    /function\s+parseRequest/,
    /function\s+parseQuery/,
    /function\s+createReply/,
    /function\s+finalizeReply/,
    /function\s+toHttpError/,
  ]) {
    assert.doesNotMatch(src, needle);
  }
  for (const file of ['errors', 'path', 'compose', 'request', 'reply']) {
    assert.doesNotMatch(read(`../src/core/${file}.js`), /app\.js/, file);
  }
});
