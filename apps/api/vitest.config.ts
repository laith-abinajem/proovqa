import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // Creates + migrates the proov_api_test database once (its own: the pipeline's tests use
    // proov_test at the same time in the full gate).
    globalSetup: ['./src/test-db.setup.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    // The setup empties 23 tables with one TRUNCATE … CASCADE: under 1 s on an idle machine, 26 s
    // measured when other work on this machine kept the disk stalled 40–67% of the time (2026-10-30;
    // a one-row insert took 5 s then). Nothing waits on another test: the time is the disk's.
    hookTimeout: 90_000,
  },
});
