import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { linkLocal, restorePublished } from '../dev-host-app.mjs';

describe('dev host app link', () => {
  let root;
  let host;
  let ui;
  let scope;
  const version = () => readFileSync(join(scope, 'billcraft-ui/version'), 'utf8');
  const install = (value) => {
    mkdirSync(join(scope, 'billcraft-ui'), { recursive: true });
    writeFileSync(join(scope, 'billcraft-ui/version'), value);
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'billcraft host '));
    host = join(root, 'CRK Project');
    ui = join(root, 'ui');
    scope = join(host, 'node_modules/@guna-yes');
    mkdirSync(ui);
    writeFileSync(join(ui, 'version'), 'local');
    install('published');
  });
  afterEach(() => rmSync(root, { recursive: true }));

  it('uses the local package, then puts the published one back', () => {
    linkLocal(host, ui);
    expect(version()).toBe('local');
    restorePublished(host);
    restorePublished(host);
    expect(version()).toBe('published');
    expect(readdirSync(scope)).toEqual(['billcraft-ui']);
    expect(readFileSync(join(ui, 'version'), 'utf8')).toBe('local');
  });

  it('recovers when the previous run was killed before cleaning up', () => {
    linkLocal(host, ui);
    linkLocal(host, ui);
    expect(version()).toBe('local');
    restorePublished(host);
    expect(version()).toBe('published');
  });

  it('keeps a package that npm installed while it was running', () => {
    linkLocal(host, ui);
    rmSync(join(scope, 'billcraft-ui'));
    install('newer');
    restorePublished(host);
    expect(version()).toBe('newer');
    expect(readdirSync(scope)).toEqual(['billcraft-ui']);
  });

  it('refuses to start without the package, and leaves links made by others alone', () => {
    rmSync(join(scope, 'billcraft-ui'), { recursive: true });
    expect(() => linkLocal(host, ui)).toThrow(/npm ci/);
    expect(existsSync(join(scope, 'billcraft-ui'))).toBe(false);

    install('published');
    linkLocal(host, ui);
    rmSync(join(scope, '.billcraft-ui-published'), { recursive: true });
    expect(() => linkLocal(host, ui)).toThrow(/did not make/);
    restorePublished(host);
    expect(lstatSync(join(scope, 'billcraft-ui')).isSymbolicLink()).toBe(true);
  });
});
