import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // Creates + migrates the proov_test database once, before any test file runs.
    globalSetup: ['./src/test-db.setup.ts'],
    // One test file at a time: every end-to-end file runs real scans that are parallel inside
    // (several browsers each). Running those files side by side oversubscribed a 6-core machine
    // about four times (load 23) and starved the quick database tests into timeouts.
    fileParallelism: false,
    // These tests talk to a real Postgres. They take 0.2–1.2 s on an idle machine but went past
    // vitest's 5 s default on a shared machine under heavy load (load 36+, zero lock waits, at
    // most 22 connections measured). End-to-end scans set their own, longer limits.
    testTimeout: 30_000,
  },
});
