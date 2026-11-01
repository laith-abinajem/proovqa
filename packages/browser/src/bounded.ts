// A time limit for browser work. Playwright gives some calls no time limit of their own —
// opening a page waits for ever when Chromium never finishes setting it up (seen 2026-11-01: a
// scan held for an hour by context.newPage() during the Saudi-visitor check). The work races a
// timer; the caller then closes or restarts the browser, which ends the stuck call (its late
// rejection is handled by the race).

export class TookTooLong extends Error {}

export async function bounded<T>(ms: number, what: string, work: () => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TookTooLong(`${what} did not finish within ${Math.round(ms / 1000)} s`)), ms);
  });
  try {
    return await Promise.race([work(), late]);
  } finally {
    clearTimeout(timer);
  }
}
