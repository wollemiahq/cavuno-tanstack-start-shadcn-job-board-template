import { defineConfig } from 'vitest/config';

import { chunkImportMapPlugin } from './scripts/chunk-import-map-plugin.mjs';
import { urlWordsPlugin } from './scripts/url-words-plugin.mjs';

import { fileURLToPath } from 'node:url';

export default defineConfig({
  // The same filtered word lists the app compiles.
  plugins: [urlWordsPlugin(), chunkImportMapPlugin()],
  resolve: {
    tsconfigPaths: true,
    alias: {
      // fileURLToPath, not `.pathname`: that percent-encodes, so a checkout
      // under a path with a space resolves to nothing and every env-touching
      // suite silently stops collecting — the exact failure this alias fixes.
      'cloudflare:workers': fileURLToPath(
        new URL('./src/test/cloudflare-workers-stub.ts', import.meta.url),
      ),
    },
  },
  test: {
    environment: 'node',
    // Worker threads start faster than forked processes: 121 s vs 136 s for
    // the full suite on 4 CPUs, with every file still isolated (2026-12-24).
    pool: 'threads',
    include: ['src/**/*.test.{ts,tsx}'],
    exclude: ['dist/**', 'node_modules/**'],
    setupFiles: ['./src/test/setup.ts'],
  },
});
