import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // Creates + migrates the proov_test database once, before any test file runs.
    globalSetup: ['./src/test-db.setup.ts'],
  },
});
