// Where things live. Two layouts run the same code:
//   - a checkout:     <repo>/src/cli.ts           (npm run harnesslab -- …, via tsx)
//   - an npm install: <pkg>/dist/cli.js           (npx @arslanym/harnesslab …, one esbuild bundle)
// So paths are never computed with a fixed number of "..": we walk up from this module to the nearest
// package.json named "@arslanym/harnesslab" (or "harnesslab", the name in older checkouts). That directory ships tasks/ (hidden tests, solutions).
// Everything the user owns (.env, runs/) lives in the current working directory instead.
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, parse, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** npm refused the bare name "harnesslab" (too close to "harness-lab"), so the package is scoped. */
export const PACKAGE_NAMES = ['@arslanym/harnesslab', 'harnesslab'];

const real = (p: string) => { try { return realpathSync(p); } catch { return p; } };

export function findPackageRoot(from: string): string {
  let dir = resolve(from);
  for (;;) {
    const pkg = join(dir, 'package.json');
    if (existsSync(pkg)) {
      try { if (PACKAGE_NAMES.includes(JSON.parse(readFileSync(pkg, 'utf8')).name)) return real(dir); } catch { /* keep walking */ }
    }
    if (dir === parse(dir).root) throw new Error(`harnesslab: no package.json named "${PACKAGE_NAMES[0]}" above ${from}`);
    dir = dirname(dir);
  }
}

/** The harnesslab package (or checkout) this code runs from: holds tasks/ and package.json. */
export const PACKAGE_ROOT = findPackageRoot(dirname(fileURLToPath(import.meta.url)));
