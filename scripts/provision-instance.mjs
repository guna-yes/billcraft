#!/usr/bin/env node
/**
 * Billcraft Phase 5 — Per-Client Cloudflare Worker + D1 Provisioning CLI.
 *
 * Generates an isolated `instances/<slug>/wrangler.jsonc` + `.env.client`
 * and optionally creates the remote D1 database, applies migrations, sets
 * the `API_KEY` secret, and deploys the Worker via `wrangler`.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, '..');

function printHelp() {
  console.log(`
Usage:
  node scripts/provision-instance.mjs --name <client-slug> [options]

Options:
  --name <slug>          Client slug (lowercase letters, digits, hyphens) [required]
  --db-name <name>       D1 database name (default: billcraft-<slug>)
  --worker-name <name>   Cloudflare Worker name (default: billcraft-api-<slug>)
  --api-key <secret>     Admin API key (default: auto-generated 32-byte hex)
  --deploy               Run wrangler to create D1, migrate, set secret, and deploy
  --dry-run              Generate instance config files without calling Cloudflare
  --help                 Show this help message
`);
}

function parseArgs(argv) {
  const args = { deploy: false, dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--help' || token === '-h') {
      args.help = true;
    } else if (token === '--deploy') {
      args.deploy = true;
    } else if (token === '--dry-run') {
      args.dryRun = true;
    } else if (token.startsWith('--') && i + 1 < argv.length) {
      const key = token.slice(2);
      args[key] = argv[i + 1];
      i += 1;
    } else {
      throw new Error(`Unknown or incomplete argument: ${token}`);
    }
  }
  return args;
}

function runWrangler(args, { input } = {}) {
  if (input !== undefined) {
    const result = spawnSync('npx', ['wrangler', ...args], {
      cwd: ROOT_DIR,
      input,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    if (result.status !== 0) {
      throw new Error(
        `wrangler ${args.join(' ')} failed:\n${result.stderr || result.stdout}`,
      );
    }
    return result.stdout;
  }

  return execFileSync('npx', ['wrangler', ...args], {
    cwd: ROOT_DIR,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function extractDatabaseId(output) {
  const uuidMatch = output.match(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
  );
  if (!uuidMatch) {
    throw new Error(
      `Could not parse D1 database_id from wrangler output:\n${output}`,
    );
  }
  return uuidMatch[0];
}

function buildWranglerConfig({ workerName, dbName, databaseId }) {
  return {
    $schema: '../../node_modules/wrangler/config-schema.json',
    name: workerName,
    main: '../../apps/worker-api/src/index.ts',
    compatibility_date: '2026-12-21',
    observability: { enabled: true },
    d1_databases: [
      {
        binding: 'DB',
        database_name: dbName,
        database_id: databaseId,
        migrations_dir: '../../packages/adapter-d1/migrations',
      },
    ],
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const slug = args.name?.trim();
  if (!slug || !/^[a-z0-9-]+$/.test(slug)) {
    throw new Error(
      '--name <client-slug> is required and must match /^[a-z0-9-]+$/',
    );
  }

  const dbName = args['db-name']?.trim() || `billcraft-${slug}`;
  const workerName = args['worker-name']?.trim() || `billcraft-api-${slug}`;
  const apiKey = args['api-key']?.trim() || randomBytes(32).toString('hex');

  const instanceDir = resolve(ROOT_DIR, 'instances', slug);
  const wranglerPath = resolve(instanceDir, 'wrangler.jsonc');
  const envClientPath = resolve(instanceDir, '.env.client');

  mkdirSync(instanceDir, { recursive: true });

  let databaseId = 'REPLACE_WITH_D1_DATABASE_ID';
  if (args.deploy && !args.dryRun) {
    console.log(`Creating D1 database "${dbName}"...`);
    const createOut = runWrangler(['d1', 'create', dbName]);
    databaseId = extractDatabaseId(createOut);
    console.log(`Created D1 database (${databaseId}).`);
  }

  const config = buildWranglerConfig({ workerName, dbName, databaseId });
  writeFileSync(wranglerPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');

  let deployedUrl = `https://${workerName}.<your-subdomain>.workers.dev`;
  if (args.deploy && !args.dryRun) {
    console.log('Applying D1 migrations to remote database...');
    runWrangler(
      [
        'd1',
        'migrations',
        'apply',
        'DB',
        '--remote',
        '--config',
        wranglerPath,
      ],
      { input: 'y\n' },
    );

    console.log('Uploading API_KEY secret...');
    runWrangler(['secret', 'put', 'API_KEY', '--config', wranglerPath], {
      input: `${apiKey}\n`,
    });

    console.log('Deploying Cloudflare Worker...');
    const deployOut = runWrangler(['deploy', '--config', wranglerPath]);
    const urlMatch = deployOut.match(/https:\/\/[^\s]+\.workers\.dev/);
    if (urlMatch) {
      deployedUrl = urlMatch[0];
    }
  }

  const envContent = [
    `# Generated by Billcraft provisioning CLI for "${slug}"`,
    `BILLCRAFT_API_URL=${deployedUrl}`,
    `BILLCRAFT_API_KEY=${apiKey}`,
    '',
  ].join('\n');
  writeFileSync(envClientPath, envContent, 'utf8');

  console.log(`\nInstance files written to instances/${slug}/:`);
  console.log(`  - instances/${slug}/wrangler.jsonc`);
  console.log(`  - instances/${slug}/.env.client`);

  if (!args.deploy || args.dryRun) {
    console.log('\nNext commands to provision & deploy to Cloudflare:');
    console.log(`  1. npx wrangler d1 create ${dbName}`);
    console.log(
      `  2. Put the returned database_id into instances/${slug}/wrangler.jsonc`,
    );
    console.log(
      `  3. npx wrangler d1 migrations apply DB --remote --config instances/${slug}/wrangler.jsonc`,
    );
    console.log(
      `  4. npx wrangler secret put API_KEY --config instances/${slug}/wrangler.jsonc`,
    );
    console.log(
      `  5. npx wrangler deploy --config instances/${slug}/wrangler.jsonc`,
    );
  } else {
    console.log(`\nProvisioning complete! Worker URL: ${deployedUrl}`);
  }
}

try {
  main();
} catch (error) {
  console.error(`Error: ${error.message}`);
  process.exit(1);
}
