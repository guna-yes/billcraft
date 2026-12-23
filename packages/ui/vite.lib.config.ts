import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  // Linked mode is for `npm run dev:admin`: it follows changes in core, and keeps the same
  // file names so that rebuilds don't pile up in dist
  ...(mode === 'linked' && {
    resolve: {
      alias: { '@guna-yes/billcraft-core': resolve(__dirname, '../core/src/index.ts') },
    },
  }),
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    lib: {
      entry: {
        'billcraft-ui': resolve(__dirname, 'src/index.ts'),
        'billcraft-client': resolve(
          __dirname,
          'src/client/billcraft-client.ts',
        ),
      },
      formats: ['es'],
      fileName: (_format, entryName) => `${entryName}.js`,
    },
    ...(mode === 'linked' && {
      rollupOptions: { output: { chunkFileNames: 'local-[name].js' } },
    }),
  },
}));
