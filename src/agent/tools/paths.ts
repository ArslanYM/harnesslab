// Every path the agent gives us is resolved INSIDE the run dir, or rejected.
import { isAbsolute, relative, resolve } from 'node:path';

export function resolveInside(runDir: string, p: string): string {
  const abs = resolve(runDir, p);
  const rel = relative(runDir, abs);
  if (rel.startsWith('..') || isAbsolute(rel)) throw new Error(`path escapes run dir: ${p}`);
  return abs;
}
