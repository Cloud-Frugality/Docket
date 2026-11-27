import { defineConfig } from 'vitest/config'

// The server's unit tests: the shared Edge Function rules, run in Node.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
})
