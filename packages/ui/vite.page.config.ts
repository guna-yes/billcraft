import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/**
 * Bundles the customer page into one importable module, so any Worker can serve it
 * without static-asset configuration: `dist/customer-page.js` exports the file
 * contents by name, plus the name of the entry file.
 */
function emitAsModule(): Plugin {
  return {
    name: 'billcraft-customer-page-module',
    generateBundle: {
      // Vite rewrites lazy imports in this same step, so take the files after it is done
      order: 'post',
      handler(_options, bundle) {
        const files: Record<string, string> = {};
        let entry = '';
        for (const [name, output] of Object.entries(bundle)) {
          if (output.type === 'chunk') {
            files[name] = output.code;
            if (output.isEntry) entry = name;
          }
          delete bundle[name];
        }
        this.emitFile({
          type: 'asset',
          fileName: 'customer-page.js',
          source: [
            `export const customerPageEntry = ${JSON.stringify(entry)};`,
            `export const customerPageFiles = ${JSON.stringify(files)};`,
            '',
          ].join('\n'),
        });
        this.emitFile({
          type: 'asset',
          fileName: 'customer-page.d.ts',
          source: [
            '/** Name of the script the page loads first. */',
            'export declare const customerPageEntry: string;',
            '/** JavaScript source by file name. Names contain a content hash. */',
            'export declare const customerPageFiles: Record<string, string>;',
            '',
          ].join('\n'),
        });
      },
    },
  };
}

const empty = resolve(__dirname, 'src/customer-page/empty.ts');

export default defineConfig({
  plugins: [emitAsModule()],
  resolve: {
    alias: {
      '@guna-yes/billcraft-core': resolve(__dirname, '../core/src/index.ts'),
      html2canvas: empty,
      canvg: empty,
      dompurify: empty,
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    modulePreload: false,
    rollupOptions: {
      input: resolve(__dirname, 'src/customer-page/main.ts'),
      output: {
        entryFileNames: 'page-[hash].js',
        chunkFileNames: '[name]-[hash].js',
      },
    },
  },
});
