import { defineConfig } from 'vitest/config'

// The access tests talk to the test project (DOCKET_TEST_REF), so they are
// kept out of `npm test` and run with `npm run test:access`.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/access/**/*.test.ts'],
    testTimeout: 120_000,
  },
})
