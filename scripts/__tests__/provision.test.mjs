import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, '../..');
const SCRIPT_PATH = resolve(ROOT_DIR, 'scripts/provision-instance.mjs');
const TEST_SLUG = 'vitest-dry-run-client';
const INSTANCE_DIR = resolve(ROOT_DIR, 'instances', TEST_SLUG);

describe('provision-instance CLI', () => {
  afterEach(() => {
    if (existsSync(INSTANCE_DIR)) {
      rmSync(INSTANCE_DIR, { recursive: true, force: true });
    }
  });

  it('generates wrangler.jsonc and .env.client in --dry-run mode', () => {
    const output = execFileSync(
      process.execPath,
      [SCRIPT_PATH, '--name', TEST_SLUG, '--api-key', 'fixed-key-123', '--dry-run'],
      { cwd: ROOT_DIR, encoding: 'utf8' },
    );

    expect(output).toContain(`instances/${TEST_SLUG}/wrangler.jsonc`);
    expect(existsSync(resolve(INSTANCE_DIR, 'wrangler.jsonc'))).toBe(true);
    expect(existsSync(resolve(INSTANCE_DIR, '.env.client'))).toBe(true);

    const wrangler = JSON.parse(
      readFileSync(resolve(INSTANCE_DIR, 'wrangler.jsonc'), 'utf8'),
    );
    expect(wrangler.name).toBe(`billcraft-api-${TEST_SLUG}`);
    expect(wrangler.d1_databases[0].database_name).toBe(`billcraft-${TEST_SLUG}`);

    const envFile = readFileSync(resolve(INSTANCE_DIR, '.env.client'), 'utf8');
    expect(envFile).toContain('BILLCRAFT_API_KEY=fixed-key-123');
  });

  it('rejects invalid client slugs', () => {
    expect(() =>
      execFileSync(
        process.execPath,
        [SCRIPT_PATH, '--name', 'Invalid Slug!', '--dry-run'],
        { cwd: ROOT_DIR, encoding: 'utf8', stdio: 'pipe' },
      ),
    ).toThrow();
  });
});
