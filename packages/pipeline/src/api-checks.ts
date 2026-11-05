// A change's API calls, made in real browser contexts so a check runs with the test account's own
// cookies, and with its bearer token when the app sends one. A token stays in memory for the check.

import { runApiCheck, type ApiAnswer, type ApiCheck, type ApiRequest, type ApiSend } from '@proov/api-testing';
import type { DetectorCandidate, BrowserSession } from '@proov/browser';
import { isOnSite } from '@proov/safety';
import type { ChangeCheckResult } from './change.js';

type Context = Awaited<ReturnType<BrowserSession['newContext']>>;

const TIMEOUT_MS = 15_000;
const MAX_ANSWER_CHARS = 200_000;

function sender(ctx: Context, headers: Record<string, string>): ApiSend {
  return async (req: ApiRequest): Promise<ApiAnswer> => {
    const answer = await ctx.request.fetch(req.url, {
      method: req.method,
      headers: { accept: 'application/json', ...headers, ...(req.body !== undefined ? { 'content-type': 'application/json' } : {}) },
      // Bytes, not a string: Playwright re-encodes a string that is not valid JSON, and broken JSON must stay broken.
      ...(req.body !== undefined ? { data: Buffer.from(req.body, 'utf8') } : {}),
      maxRedirects: 0,
      failOnStatusCode: false,
      timeout: TIMEOUT_MS,
    });
    return { status: answer.status(), contentType: answer.headers()['content-type'] ?? '', text: (await answer.text()).slice(0, MAX_ANSWER_CHARS) };
  };
}

/** The bearer token the app itself sends once the test account's page opens, or null when it uses cookies. */
async function bearerOf(ctx: Context, url: string, site: string): Promise<string | null> {
  const page = await ctx.newPage();
  let token: string | null = null;
  page.on('request', (r) => {
    const auth = r.headers()['authorization'];
    if (auth?.startsWith('Bearer ') && isOnSite(r.url(), site)) token = auth;
  });
  try {
    await page.goto(url, { waitUntil: 'networkidle', timeout: TIMEOUT_MS });
  } catch (e) {
    console.warn(`[api-checks] the page that shows a token did not settle: ${(e as Error).message.split('\n')[0]}`);
  } finally {
    await page.close().catch(() => {});
  }
  return token;
}

export interface ApiCheckResult {
  result: ChangeCheckResult;
  candidates: DetectorCandidate[];
}

export async function runApiChecks(o: {
  checks: ApiCheck[];
  /** The reads no plan chose, reported together as one result. */
  sweep: ApiCheck[];
  /** A fresh browser context, logged in as `role` when given; null when that login did not work. */
  newContext: (role?: string) => Promise<Context | null>;
  /** Writes reach the API on a test site only. */
  allowWrites: boolean;
  origin: string;
  /** Sent with every call: the scanner's name and the site's own access headers. */
  headers: Record<string, string>;
  /** The page a logged-in test account lands on. */
  landingOf: (role: string) => string | undefined;
  /** A write Proov never sends, by its address: paying, ordering, making an account. */
  refuse: (method: string, path: string) => string | null;
  onCheck?: (i: number, check: ApiCheck) => Promise<void>;
}): Promise<ApiCheckResult[]> {
  const results: ApiCheckResult[] = [];
  const sweepRuns: ApiCheckResult[] = [];
  for (const [i, check] of [...o.checks, ...o.sweep].entries()) {
    await o.onCheck?.(i, check);
    const inSweep = i >= o.checks.length;
    const into = inSweep ? sweepRuns : results;
    const { url, verify, role, name, method } = check;
    const as = { name: `API: ${name}`, verify, startUrl: url, ...(role ? { role } : {}) };
    const refused = method === 'GET' ? null : o.refuse(method, new URL(url).pathname);
    if (refused) {
      into.push({ result: { ...as, outcome: 'not-verified', steps: [], reason: refused }, candidates: [] });
      continue;
    }
    const ctx = await o.newContext(role);
    if (!ctx) {
      into.push({ result: { ...as, outcome: 'not-verified', steps: [], reason: `the "${role}" test login did not work in this scan` }, candidates: [] });
      continue;
    }
    const visitor = role ? await o.newContext() : null;
    try {
      const landing = role ? o.landingOf(role) : undefined;
      const bearer = landing ? await bearerOf(ctx, landing, o.origin) : null;
      const run = await runApiCheck(check, {
        send: sender(ctx, { ...o.headers, ...(bearer ? { authorization: bearer } : {}) }),
        ...(visitor ? { sendAsVisitor: sender(visitor, o.headers) } : {}),
        allowWrites: o.allowWrites,
      });
      into.push({ result: { ...as, outcome: run.outcome, steps: run.steps, ...(run.reason ? { reason: run.reason } : {}) }, candidates: run.candidates });
    } finally {
      await visitor?.close().catch(() => {});
      await ctx.close().catch(() => {});
    }
  }
  if (sweepRuns.length) results.push(sweepResult(sweepRuns, o.origin));
  return results;
}

/** One line of the report for the whole sweep: each endpoint's calls are its steps. */
function sweepResult(runs: ApiCheckResult[], origin: string): ApiCheckResult {
  const failed = runs.filter((r) => r.result.outcome === 'failed');
  const answered = runs.filter((r) => r.result.outcome === 'passed').length;
  const steps = runs.flatMap((r) => r.result.steps.map((s) => s.replace(/^\d+\. /, ''))).map((s, i) => `${i + 1}. ${s}`);
  const reason = failed.length ? `${failed.length} of ${runs.length} endpoint(s) failed: ${failed[0]!.result.reason}` : answered ? undefined : 'No endpoint could be judged: they need a login or a permission Proov did not have.';
  return {
    result: {
      name: 'API: the other endpoints',
      verify: 'Each endpoint the pages call or the changed code names answers without a server error, and refuses a visitor when it needs a login',
      startUrl: `${origin}/`,
      outcome: failed.length ? 'failed' : answered ? 'passed' : 'not-verified',
      steps,
      ...(reason ? { reason } : {}),
    },
    candidates: runs.flatMap((r) => r.candidates),
  };
}
