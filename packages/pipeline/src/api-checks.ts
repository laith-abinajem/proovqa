// A change's API calls, made in real browser contexts so a check runs with the test account's own
// cookies, and with its bearer token when the app sends one. A token stays in memory for the check.

import { GRAPHQL_SCHEMA_QUERY, graphqlOutline, graphqlSweep, runApiCheck, type ApiAnswer, type ApiCheck, type ApiRequest, type ApiSend } from '@proov/api-testing';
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
  /** How many calls in it show the API working. A planned check that passed does, even by being refused
   *  as it promised; an endpoint no plan chose does only by answering. */
  proved: number;
}

/** How calls reach the site: its address, its access headers and the accounts Proov may use. */
interface ApiAccess {
  /** A fresh browser context, logged in as `role` when given; null when that login did not work. */
  newContext: (role?: string) => Promise<Context | null>;
  origin: string;
  /** The address the owner saved. A check elsewhere (the home page redirected away) sends nothing. */
  site: string;
  /** Sent with every call: the scanner's name and the site's own access headers. */
  headers: Record<string, string>;
  /** The page a logged-in test account lands on. */
  landingOf: (role: string) => string | undefined;
  /** The site's saved API token: a check that names its role sends it, with no sign-in. */
  apiToken?: { role: string; value: string } | undefined;
}

/** The account a call's browser context signs in as: a saved token needs no sign-in. */
const signsInAs = (role: string | undefined, o: ApiAccess) => (role === o.apiToken?.role ? undefined : role);

/** The token a call as `role` carries: the saved one, or the one the app itself sends. */
async function bearerFor(ctx: Context, role: string | undefined, o: ApiAccess): Promise<string | null> {
  if (role !== undefined && role === o.apiToken?.role) return `Bearer ${o.apiToken.value}`;
  const landing = role ? o.landingOf(role) : undefined;
  return landing ? bearerOf(ctx, landing, o.origin) : null;
}

/** What a GraphQL API lists about itself, for the planner to name real operations. Plain HTTP, as the
 *  plan comes before any browser: the saved token never follows a redirect off the site. */
export async function graphqlOutlineOf(ask: typeof fetch, url: string, site: string, userAgent: string, apiToken?: string | null): Promise<string[]> {
  if (!isOnSite(url, site)) return [];
  try {
    const answer = await ask(url, {
      method: 'POST',
      redirect: 'manual',
      headers: { accept: 'application/json', 'content-type': 'application/json', 'user-agent': userAgent, ...(apiToken ? { authorization: `Bearer ${apiToken}` } : {}) },
      body: JSON.stringify({ query: GRAPHQL_SCHEMA_QUERY }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return graphqlOutline(await answer.text());
  } catch (e) {
    console.warn(`[api-checks] the GraphQL API could not be asked what it lists: ${(e as Error).message.split('\n')[0]}`);
    return [];
  }
}

/** What a GraphQL API says it can read, as calls for the sweep. A note says when it would not say. */
export async function graphqlReads(url: string, role: string | undefined, planned: ApiCheck[], o: ApiAccess): Promise<{ checks: ApiCheck[]; note?: string }> {
  if (!isOnSite(url, o.site)) return { checks: [] };
  const silent = { checks: [], note: 'This GraphQL API does not list what it can read, so only the calls in the plan were made.' };
  const ctx = await o.newContext(signsInAs(role, o));
  if (!ctx) return { checks: [], note: `The "${role}" test login did not work, so the GraphQL API was not asked what it can read.` };
  try {
    const bearer = await bearerFor(ctx, role, o);
    const a = await sender(ctx, { ...o.headers, ...(bearer ? { authorization: bearer } : {}) })({ method: 'POST', url, body: JSON.stringify({ query: GRAPHQL_SCHEMA_QUERY }) });
    const checks = graphqlSweep({ url, answer: a.text, planned, ...(role ? { role } : {}) });
    return checks.length ? { checks } : silent;
  } catch (e) {
    return { checks: [], note: `The GraphQL API could not be asked what it can read: ${(e as Error).message.split('\n')[0]}` };
  } finally {
    await ctx.close().catch(() => {});
  }
}

export async function runApiChecks(
  o: ApiAccess & {
    checks: ApiCheck[];
    /** The reads no plan chose, reported together as one result. */
    sweep: ApiCheck[];
    /** Writes reach the API on a test site only. */
    allowWrites: boolean;
    /** Each test account's own name, to notice it in another account's answers. */
    accountNames?: Map<string, string>;
    /** A write Proov never sends, by its address: paying, ordering, making an account. */
    refuse: (method: string, path: string) => string | null;
    /** A second look at a field a planned check did not find: the site, or the check's own guess? */
    review?: (check: ApiCheck, why: string, structure: string[]) => Promise<{ real: true } | { real: false; why: string } | null>;
    onCheck?: (i: number, check: ApiCheck) => Promise<void>;
  },
): Promise<ApiCheckResult[]> {
  const results: ApiCheckResult[] = [];
  const sweepRuns: ApiCheckResult[] = [];
  const triedBadInput = new Set<string>();
  for (const [i, check] of [...o.checks, ...o.sweep].entries()) {
    await o.onCheck?.(i, check);
    const inSweep = i >= o.checks.length;
    const into = inSweep ? sweepRuns : results;
    const { url, verify, role, name, method } = check;
    const as = { name: `API: ${name}`, verify, startUrl: url, ...(role ? { role } : {}) };
    if (!isOnSite(url, o.site)) {
      into.push({ result: { ...as, outcome: 'not-verified', steps: [], reason: `${new URL(url).host} is not the site's own address, so nothing was sent to it.` }, candidates: [], proved: 0 });
      continue;
    }
    const refused = method === 'GET' ? null : o.refuse(method, new URL(url).pathname);
    if (refused) {
      into.push({ result: { ...as, outcome: 'not-verified', steps: [], reason: refused }, candidates: [], proved: 0 });
      continue;
    }
    const ctx = await o.newContext(signsInAs(role, o));
    if (!ctx) {
      into.push({ result: { ...as, outcome: 'not-verified', steps: [], reason: `the "${role}" test login did not work in this scan` }, candidates: [], proved: 0 });
      continue;
    }
    const visitor = role ? await o.newContext() : null;
    try {
      const bearer = await bearerFor(ctx, role, o);
      const run = await runApiCheck(check, {
        triedBadInput,
        send: sender(ctx, { ...o.headers, ...(bearer ? { authorization: bearer } : {}) }),
        ...(visitor ? { sendAsVisitor: sender(visitor, o.headers) } : {}),
        allowWrites: o.allowWrites,
        ...(role && o.accountNames ? { otherAccounts: [...o.accountNames].filter(([r]) => r !== role).map(([, name]) => name) } : {}),
      });
      const judged = run.lacks && o.review && !inSweep ? await o.review(check, run.lacks.why, run.lacks.structure) : null;
      if (judged && !judged.real) {
        run.candidates = run.candidates.filter((c) => c.ruleId !== 'api-check-failed');
        // Bad input that crashed it is still its own failure.
        if (run.reason === run.lacks?.why) [run.outcome, run.reason] = ['not-verified', `It answered, but the check may be wrong: ${judged.why}`];
      }
      into.push({ result: { ...as, outcome: run.outcome, steps: run.steps, ...(run.reason ? { reason: run.reason } : {}) }, candidates: run.candidates, proved: (inSweep ? run.answered : run.outcome === 'passed') ? 1 : 0 });
    } finally {
      await visitor?.close().catch(() => {});
      await ctx.close().catch(() => {});
    }
  }
  if (sweepRuns.length) results.push(sweepResult(sweepRuns, o.origin));
  // One crash found by several checks is one finding: the first check's evidence stands for them.
  const reported = new Set<string>();
  for (const r of results) {
    r.candidates = r.candidates.filter((c) => {
      const key = `${c.ruleId} ${c.locator}`;
      if (reported.has(key)) return false;
      reported.add(key);
      return true;
    });
  }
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
    proved: runs.reduce((n, r) => n + r.proved, 0),
  };
}
