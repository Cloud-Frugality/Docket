import { defineConfig } from 'vitest/config'

// The access tests talk to the test project (DOCKET_TEST_REF), so they are
// kept out of `npm test` and run with `npm run test:access`.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/access/**/*.test.ts'],
    // Gives the board handlers, written for Deno, the one thing they read through it.
    setupFiles: ['tests/access/setup.ts'],
    // Each file wipes and rebuilds the same world, so they take their turn.
    fileParallelism: false,
    testTimeout: 120_000,
  },
})
