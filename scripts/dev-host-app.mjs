#!/usr/bin/env node
/**
 * Runs a host app's dev server with the local `packages/ui` instead of its published copy.
 *
 * While it runs, `node_modules/@guna-yes/billcraft-ui` in the host app is a link to this
 * repo. The published copy is kept beside it and put back on exit, so nothing the host
 * app commits, installs, or releases changes.
 *
 * Usage: node scripts/dev-host-app.mjs <host-app-folder> [--restore | dev-server arguments]
 * `--restore` only puts the published copy back, in case a run was force-killed.
 */

import { execFileSync, spawn } from 'node:child_process';
import { existsSync, lstatSync, renameSync, rmSync, symlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const UI_DIR = join(ROOT_DIR, 'packages/ui');

const isLink = (path) => lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;

function packagePaths(hostDir) {
  const scope = join(hostDir, 'node_modules/@guna-yes');
  return {
    installed: join(scope, 'billcraft-ui'),
    published: join(scope, '.billcraft-ui-published'),
  };
}

/** Puts the published package back. Safe to call at any time, and more than once. */
export function restorePublished(hostDir) {
  const { installed, published } = packagePaths(hostDir);
  if (isLink(installed) && existsSync(published)) {
    rmSync(installed);
    renameSync(published, installed);
  } else if (existsSync(installed) && existsSync(published)) {
    // `npm install` ran meanwhile and already put a fresh copy in place
    rmSync(published, { recursive: true });
  }
}

/** Points the host app at the local package and keeps the published one beside it. */
export function linkLocal(hostDir, uiDir = UI_DIR) {
  const { installed, published } = packagePaths(hostDir);
  // Left over when an earlier run was killed before it could clean up
  restorePublished(hostDir);
  if (isLink(installed)) {
    throw new Error(`${installed} is already a link that this script did not make.`);
  }
  if (!existsSync(installed)) {
    throw new Error(`@guna-yes/billcraft-ui is not installed in ${hostDir}. Run npm ci there first.`);
  }
  renameSync(installed, published);
  symlinkSync(uiDir, installed, 'dir');
}

function main() {
  const [folder, ...serverArgs] = process.argv.slice(2);
  if (!folder) {
    throw new Error('Usage: node scripts/dev-host-app.mjs <host-app-folder> [dev-server arguments]');
  }
  const hostDir = resolve(folder);
  if (serverArgs.includes('--restore')) {
    restorePublished(hostDir);
    console.log(`${hostDir} uses its installed billcraft-ui.`);
    return;
  }
  const npm = (args) => execFileSync('npm', args, { cwd: ROOT_DIR, stdio: 'inherit' });

  console.log('Building the local billcraft-ui...');
  npm(['run', 'build', '-w', '@guna-yes/billcraft-core', '--silent']);
  npm(['run', 'build:local', '-w', '@guna-yes/billcraft-ui', '--silent']);

  linkLocal(hostDir);
  process.on('exit', () => restorePublished(hostDir));
  console.log(`${hostDir} now uses the local billcraft-ui. Press Ctrl+C to stop and undo this.`);

  // Own process groups, so stopping reaches the servers that npm starts
  const start = (args, cwd) =>
    spawn('npm', args, { cwd, stdio: ['ignore', 'inherit', 'inherit'], detached: true });
  const children = [
    start(['run', 'watch', '-w', '@guna-yes/billcraft-ui', '--silent'], ROOT_DIR),
    // Prebundling caches packages, which would hide local changes
    start(['run', 'dev', '--', '--no-prebundle', ...serverArgs], hostDir),
  ];

  let stopping = false;
  const stop = (code) => {
    if (stopping) return;
    stopping = true;
    for (const child of children) {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {
        // Already stopped
      }
    }
    process.exit(code);
  };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => stop(0));
  for (const child of children) {
    child.on('error', (error) => {
      console.error(error.message);
      stop(1);
    });
    child.on('exit', (code) => stop(code ?? 1));
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`Error: ${error.message}`);
    process.exit(1);
  }
}
