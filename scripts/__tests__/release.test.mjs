import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  bumpSemver,
  parseReleaseArgs,
  updateLockfileWorkspaces,
  updateManifestVersion,
} from '../release.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, '../..');
const SCRIPT_PATH = resolve(ROOT_DIR, 'scripts/release.mjs');

describe('release script helpers', () => {
  it('bumps patch, minor, major, and explicit versions', () => {
    expect(bumpSemver('0.1.1')).toBe('0.1.2');
    expect(bumpSemver('0.1.1', 'patch')).toBe('0.1.2');
    expect(bumpSemver('0.1.1', 'minor')).toBe('0.2.0');
    expect(bumpSemver('0.1.1', 'major')).toBe('1.0.0');
    expect(bumpSemver('0.1.1', 'v0.3.0')).toBe('0.3.0');
    expect(bumpSemver('0.1.1', '0.3.0')).toBe('0.3.0');
  });

  it('rejects invalid or identical target versions', () => {
    expect(() => bumpSemver('0.1.1', '0.1.1')).toThrow(/identical/i);
    expect(() => bumpSemver('0.1.1', 'beta')).toThrow(/invalid release target/i);
    expect(() => bumpSemver('not-semver', 'patch')).toThrow(/invalid current version/i);
  });

  it('parses CLI args and flags', () => {
    expect(parseReleaseArgs([])).toEqual({
      target: 'patch',
      dryRun: false,
      skipChecks: false,
    });
    expect(parseReleaseArgs(['minor', '--dry-run', '--skip-checks'])).toEqual({
      target: 'minor',
      dryRun: true,
      skipChecks: true,
    });
    expect(() => parseReleaseArgs(['--unknown'])).toThrow(/unknown flag/i);
  });

  it('prints release plan in --dry-run mode without modifying files', () => {
    const currentVersion = JSON.parse(
      readFileSync(resolve(ROOT_DIR, 'packages/ui/package.json'), 'utf8'),
    ).version;
    const expectedNext = bumpSemver(currentVersion, 'patch');

    const output = execFileSync(
      process.execPath,
      [SCRIPT_PATH, 'patch', '--dry-run'],
      { cwd: ROOT_DIR, encoding: 'utf8' },
    );
    expect(output).toContain(
      `Release plan: ${currentVersion} -> ${expectedNext} (tag v${expectedNext}`,
    );
    expect(output).toContain('[dry-run]');
  });

  it('updates version and internal @guna-yes/billcraft-* ranges in manifests and lockfile', () => {
    const pkg = updateManifestVersion(
      {
        name: '@guna-yes/billcraft-ui',
        version: '0.1.3',
        devDependencies: {
          '@guna-yes/billcraft-core': '^0.1.0',
          lit: '^3.2.1',
        },
      },
      '1.0.0',
    );
    expect(pkg.version).toBe('1.0.0');
    expect(pkg.devDependencies['@guna-yes/billcraft-core']).toBe('^1.0.0');
    expect(pkg.devDependencies.lit).toBe('^3.2.1');

    const lock = updateLockfileWorkspaces(
      {
        packages: {
          'packages/ui': {
            name: '@guna-yes/billcraft-ui',
            version: '0.1.3',
            devDependencies: { '@guna-yes/billcraft-core': '^0.1.0' },
          },
        },
      },
      ['packages/ui'],
      '1.0.0',
    );
    expect(lock.packages['packages/ui'].version).toBe('1.0.0');
    expect(lock.packages['packages/ui'].devDependencies['@guna-yes/billcraft-core']).toBe('^1.0.0');
  });
});
