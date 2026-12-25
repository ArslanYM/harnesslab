// A flight recorder for agent runs: one JSON object per line (JSONL), secrets redacted on write.
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

const KEY_PATTERN = /sk-[A-Za-z0-9]{16,}/g;

export function redactSecrets(text: string, secrets: string[]): string {
  let out = text;
  for (const s of secrets) if (s) out = out.split(s).join('[REDACTED]');
  return out.replace(KEY_PATTERN, '[REDACTED]');
}

export class Tracer {
  readonly file: string;
  private readonly secrets: string[];

  constructor(file: string, secrets: string[]) {
    this.file = file;
    this.secrets = secrets;
    mkdirSync(dirname(file), { recursive: true });
  }

  event(type: string, data: Record<string, unknown>): void {
    // Synchronous append: a crash mid-run still leaves every earlier event on disk.
    const line = JSON.stringify({ t: new Date().toISOString(), type, ...data });
    appendFileSync(this.file, redactSecrets(line, this.secrets) + '\n');
  }
}

export function readTrace(file: string): Array<Record<string, unknown>> {
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
}
