#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { run } from './cli.js';

const stdin = process.argv.includes('-') ? readFileSync(0, 'utf8') : '';
process.exitCode = run(process.argv.slice(2), {
  readFile: path => readFileSync(path, 'utf8'),
  stdin,
  stdout: process.stdout,
  stderr: process.stderr,
});
