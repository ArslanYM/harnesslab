// A flight recorder for agent runs: one JSON object per line (JSONL), secrets redacted on write.
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

// A net under the exact-match redaction: key shapes (OpenAI-style, Anthropic, OpenRouter, Groq, Google).
// The prefixed forms need a word boundary, or "task-…" matches.
const KEY_PATTERN = /sk-[A-Za-z0-9]{16,}|\bsk-(?:ant|proj|or|svcacct)-[A-Za-z0-9_-]{16,}|\bgsk_[A-Za-z0-9]{20,}|\bAIza[A-Za-z0-9_-]{30,}/g;

export function redactSecrets(text: string, secrets: string[]): string {
  let out = text;
  for (const s of secrets) if (s) out = out.split(s).join('[REDACTED]');
  return out.replace(KEY_PATTERN, '[REDACTED]');
}

export class Tracer {
  readonly file: string;
  private readonly secrets: string[];
  private readonly onEvent?: (e: Record<string, unknown>) => void;

  /** onEvent: optional live callback (e.g. the CLI's step log). Receives the redacted event. */
  constructor(file: string, secrets: string[], onEvent?: (e: Record<string, unknown>) => void) {
    this.file = file;
    this.secrets = secrets;
    this.onEvent = onEvent;
    mkdirSync(dirname(file), { recursive: true });
  }

  event(type: string, data: Record<string, unknown>): void {
    // Synchronous append: a crash mid-run still leaves every earlier event on disk.
    const line = JSON.stringify({ t: new Date().toISOString(), type, ...data });
    const redacted = redactSecrets(line, this.secrets);
    appendFileSync(this.file, redacted + '\n');
    this.onEvent?.(JSON.parse(redacted));
  }
}

/** Reads a JSONL trace. A torn line (the run was killed mid-write) is skipped, not fatal. */
export function readTrace(file: string): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* torn line */ }
  }
  return out;
}
