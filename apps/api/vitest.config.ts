import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // Creates + migrates the proov_api_test database once (its own: the pipeline's tests use
    // proov_test at the same time in the full gate).
    globalSetup: ['./src/test-db.setup.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
  },
});
