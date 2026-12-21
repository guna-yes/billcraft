import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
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
  },
});
