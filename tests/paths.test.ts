// The package root must be found the same way from src/ (a checkout) and from dist/ (an npm install).
import { describe, it, expect } from 'vitest';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findPackageRoot, PACKAGE_ROOT } from '../src/util/paths.ts';

const REPO = realpathSync(resolve(fileURLToPath(new URL('..', import.meta.url))));

describe('findPackageRoot', () => {
  it('finds the checkout from src/util', () => {
    expect(PACKAGE_ROOT).toBe(REPO);
    expect(findPackageRoot(join(REPO, 'src', 'util'))).toBe(REPO);
  });
  it('finds an installed package from its dist/ dir, skipping the user project package.json above it', () => {
    const user = realpathSync(mkdtempSync(join(tmpdir(), 'hl-paths-')));
    writeFileSync(join(user, 'package.json'), JSON.stringify({ name: 'my-project' }));
    const pkg = join(user, 'node_modules', '@arslanym', 'harnesslab');
    mkdirSync(join(pkg, 'dist'), { recursive: true });
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: '@arslanym/harnesslab' }));
    expect(findPackageRoot(join(pkg, 'dist'))).toBe(pkg);
  });
  it('throws when there is no harnesslab package above', () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'hl-paths-')));
    expect(() => findPackageRoot(dir)).toThrow(/no package.json named "@arslanym\/harnesslab"/);
  });
});
