import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // One test file at a time: every file here launches its own Chromium (some record video or
    // throttle the CPU). Side by side, alongside the other packages' tests in the full gate, a
    // dozen browsers starved each other and closing them overran the 10 s hook limit
    // (2026-10-30). Same decision as packages/pipeline.
    fileParallelism: false,
  },
});
