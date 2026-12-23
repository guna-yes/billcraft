#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, '..');

const WORKSPACE_PACKAGE_PATHS = [
  'packages/core/package.json',
  'packages/adapter-d1/package.json',
  'packages/backend/package.json',
  'packages/ui/package.json',
  'apps/worker-api/package.json',
];

const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)$/;

/** Compute the next semver string from current version and target ('patch'|'minor'|'major'|'X.Y.Z'). */
export function bumpSemver(current, target = 'patch') {
  const curMatch = SEMVER_RE.exec(current.trim());
  if (!curMatch) {
    throw new Error(`Invalid current version: "${current}"`);
  }
  const major = Number(curMatch[1]);
  const minor = Number(curMatch[2]);
  const patch = Number(curMatch[3]);

  if (target === 'patch') return `${major}.${minor}.${patch + 1}`;
  if (target === 'minor') return `${major}.${minor + 1}.0`;
  if (target === 'major') return `${major + 1}.0.0`;

  const explicitMatch = SEMVER_RE.exec(target.trim());
  if (!explicitMatch) {
    throw new Error(
      `Invalid release target "${target}". Use patch, minor, major, or X.Y.Z.`,
    );
  }
  const next = `${explicitMatch[1]}.${explicitMatch[2]}.${explicitMatch[3]}`;
  if (next === `${major}.${minor}.${patch}`) {
    throw new Error(`Target version ${next} is identical to current version.`);
  }
  return next;
}

const INTERNAL_PKG_PREFIX = '@guna-yes/billcraft-';

/** Update version and internal @guna-yes/billcraft-* dependency ranges in a manifest object. */
export function updateManifestVersion(manifest, nextVersion) {
  manifest.version = nextVersion;
  for (const field of ['dependencies', 'devDependencies']) {
    const deps = manifest[field];
    if (!deps || typeof deps !== 'object') continue;
    for (const name of Object.keys(deps)) {
      if (name.startsWith(INTERNAL_PKG_PREFIX)) {
        deps[name] = `^${nextVersion}`;
      }
    }
  }
  return manifest;
}

/** Update workspace package entries inside package-lock.json without hitting npm registry. */
export function updateLockfileWorkspaces(lockfile, workspacePaths, nextVersion) {
  if (!lockfile.packages || typeof lockfile.packages !== 'object') {
    throw new Error('Invalid package-lock.json: missing packages map.');
  }
  for (const relPath of workspacePaths) {
    const entry = lockfile.packages[relPath];
    if (!entry) {
      throw new Error(`Missing workspace entry "${relPath}" in package-lock.json.`);
    }
    updateManifestVersion(entry, nextVersion);
  }
  return lockfile;
}

/** Parse CLI arguments for the release script. */
export function parseReleaseArgs(argv) {
  let target = 'patch';
  let dryRun = false;
  let skipChecks = false;

  for (const arg of argv) {
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--skip-checks') {
      skipChecks = true;
    } else if (!arg.startsWith('-')) {
      target = arg;
    } else {
      throw new Error(`Unknown flag: ${arg}`);
    }
  }

  return { target, dryRun, skipChecks };
}

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, {
    cwd: ROOT_DIR,
    encoding: 'utf8',
    stdio: opts.capture ? 'pipe' : 'inherit',
  });
}

function main() {
  const { target, dryRun, skipChecks } = parseReleaseArgs(process.argv.slice(2));

  const uiPkgPath = resolve(ROOT_DIR, 'packages/ui/package.json');
  const currentVersion = JSON.parse(readFileSync(uiPkgPath, 'utf8')).version;
  const nextVersion = bumpSemver(currentVersion, target);
  const tagName = `v${nextVersion}`;

  const status = run('git', ['status', '--porcelain'], { capture: true }).trim();
  if (status && !dryRun) {
    throw new Error(
      'Working tree has uncommitted changes. Commit your edits first, then run `npm run release`.',
    );
  }

  const branch = run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
    capture: true,
  }).trim();
  if (branch === 'HEAD' && !dryRun) {
    throw new Error('Detached HEAD detected. Checkout a branch (e.g. main) before releasing.');
  }

  const existingTag = run('git', ['tag', '-l', tagName], { capture: true }).trim();
  if (existingTag && !dryRun) {
    throw new Error(`Tag ${tagName} already exists locally.`);
  }

  console.log(`Release plan: ${currentVersion} -> ${nextVersion} (tag ${tagName}, branch ${branch})`);
  if (dryRun) {
    console.log('[dry-run] Would run checks, bump workspace package.json versions, update package-lock.json, commit, tag, and push.');
    return;
  }

  if (!skipChecks) {
    console.log('Running typecheck, tests, and build...');
    run('npm', ['run', 'typecheck']);
    run('npm', ['test']);
    run('npm', ['run', 'build']);
  }

  for (const relPath of WORKSPACE_PACKAGE_PATHS) {
    const absPath = resolve(ROOT_DIR, relPath);
    const pkg = JSON.parse(readFileSync(absPath, 'utf8'));
    updateManifestVersion(pkg, nextVersion);
    writeFileSync(absPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
  }

  const lockPath = resolve(ROOT_DIR, 'package-lock.json');
  const lockfile = JSON.parse(readFileSync(lockPath, 'utf8'));
  updateLockfileWorkspaces(lockfile, WORKSPACE_PACKAGE_PATHS, nextVersion);
  writeFileSync(lockPath, `${JSON.stringify(lockfile, null, 2)}\n`, 'utf8');

  run('git', ['add', ...WORKSPACE_PACKAGE_PATHS, 'package-lock.json']);
  run('git', ['commit', '-m', `chore: release ${tagName}`]);
  run('git', ['tag', '-a', tagName, '-m', tagName]);
  run('git', ['push', 'origin', branch]);
  run('git', ['push', 'origin', tagName]);

  console.log(`\nReleased ${tagName}!`);
  console.log(`GitHub Actions will publish @guna-yes/billcraft-ui@${nextVersion}.`);
  console.log(`Next in crk-admin: npm install @guna-yes/billcraft-ui@${nextVersion}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
