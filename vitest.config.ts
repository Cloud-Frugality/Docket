import path from 'node:path'
import { defineConfig } from 'vitest/config'

// Standalone Vitest config, deliberately NOT merged with vite.config.ts: the
// app's config pulls in the React/Tailwind/CSP plugins against Vite 8
// (rolldown), none of which the node-environment unit tests need.
export default defineConfig({
  test: {
    environment: 'node',
    // Unit tests live ONLY in tests/ (mirroring src/), never colocated — the
    // folder has its own tsconfig so tests are type-checked by `tsc -b`
    // without ever entering the app bundle.
    include: ['tests/**/*.test.ts'],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
})
