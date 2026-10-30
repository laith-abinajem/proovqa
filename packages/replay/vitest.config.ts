import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // Test files launch Chromium: one at a time, like packages/browser and packages/pipeline.
    fileParallelism: false,
    // Opening and closing a Chromium in beforeAll / afterAll can take over 10 s while other
    // packages' browsers run in the full gate (measured 2026-10-30, see packages/browser).
    hookTimeout: 30_000,
  },
});
