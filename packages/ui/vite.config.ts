import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { defineConfig } from 'vite';

// Local preview only (the published build uses vite.lib.config.ts).
// BILLCRAFT_INSTANCE=<slug> connects the preview to that client's live Worker.
const instance = process.env.BILLCRAFT_INSTANCE ?? '';
const live = instance
  ? parseEnv(
      readFileSync(
        resolve(__dirname, '../../instances', instance, '.env.client'),
        'utf8',
      ),
    )
  : {};

export default defineConfig(({ command }) => {
  if (command === 'build' && instance) {
    throw new Error('The live preview holds an API key and must not be built.');
  }
  return {
    root: 'demo',
    define: {
      __BILLCRAFT_PREVIEW__: JSON.stringify({
        instance,
        apiUrl: live.BILLCRAFT_API_URL ?? 'http://localhost:8787',
        apiKey: live.BILLCRAFT_API_KEY ?? '',
      }),
    },
    resolve: {
      alias: {
        '@guna-yes/billcraft-core': resolve(__dirname, '../core/src/index.ts'),
      },
    },
    server: {
      host: 'localhost',
      port: 5175,
      strictPort: true,
    },
  };
});
