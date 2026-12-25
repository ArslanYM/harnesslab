// Every path the agent gives us is resolved INSIDE the run dir, or rejected.
// Checked twice: as text (no ../ escapes), and on disk (no symlink that points outside).
import { lstatSync, realpathSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';

const inside = (root: string, p: string) => {
  const rel = relative(root, p);
  return !(rel.startsWith('..') || isAbsolute(rel));
};

export function resolveInside(runDir: string, p: string): string {
  const abs = resolve(runDir, p);
  if (!inside(runDir, abs)) throw new Error(`path escapes run dir: ${p}`);
  // Follow symlinks: the nearest part of the path that exists must really live inside the run dir.
  // lstat, not exists: a dangling symlink "doesn't exist" but writing to it would create its target.
  const lexists = (x: string) => { try { lstatSync(x); return true; } catch { return false; } };
  let probe = abs;
  while (probe !== runDir && !lexists(probe)) probe = dirname(probe);
  let realProbe: string;
  try { realProbe = realpathSync(probe); } catch { throw new Error(`path escapes run dir (dangling symlink): ${p}`); }
  if (!inside(realpathSync(runDir), realProbe)) throw new Error(`path escapes run dir (via a symlink): ${p}`);
  return abs;
}
