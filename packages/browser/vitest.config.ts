import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // One test file at a time: every file here launches its own Chromium (some record video or
    // throttle the CPU). Side by side, alongside the other packages' tests in the full gate, a
    // dozen browsers starved each other and closing them overran the 10 s hook limit
    // (2026-10-30). Same decision as packages/pipeline.
    fileParallelism: false,
    // Opening and closing a Chromium in beforeAll / afterAll: in the full gate, with other
    // packages' browsers running at the same time, one close took about 10 s (resilience file:
    // 14.2 s, its tests 4.1 s — 2026-10-30), past vitest's 10 s hook default. Same reasoning as
    // packages/pipeline's testTimeout.
    hookTimeout: 30_000,
  },
});
