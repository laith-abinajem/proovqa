// Many users at once (scan step 4e, verified owners only, opt-in): several sessions — the same
// test account logged in from several places, other accounts, visitors — log in at the same
// time, then load the key pages and repeat the site's own API reads together, in short bursts.
// What it finds: logins that fail when made together, sessions that end each other, pages and
// endpoints that fail (5xx, dropped connections, time-outs) or slow down sharply only when
// several users use them at once, and where the site starts refusing (429).
//
// It is a concurrency test, not a load test: hard caps by environment (sessions, requests per
// second, total requests), reads only (GET pages and the GET endpoints the pages themselves
// called, never a log-out / delete / cancel address), a short time budget, and it stops early
// when the site starts failing or refusing — a test must never be what takes a site down.

import type { ApiEndpoint } from '@proov/api-testing';
import type { BrowserSession, DetectorCandidate } from '@proov/browser';
import { loggedInUrlRisk } from '@proov/safety';
import type { RoleSession } from './role-session.js';

type BrowserContext = Awaited<ReturnType<BrowserSession['newContext']>>;

/** Hard limits. Production: what a handful of real customers would do at once. */
export const CONCURRENCY_LIMITS = {
  production: { sessions: 10, rps: 20, requests: 600 },
  test: { sessions: 25, rps: 50, requests: 2000 },
} as const;

export interface ConcurrencyTarget {
  kind: 'page' | 'api';
  url: string;
  /** Account whose sessions use it; none = visitors. */
  role?: string;
  /** "GET /api/orders/:id" or the page path. */
  label: string;
}

export interface TargetResult extends ConcurrencyTarget {
  /** One request by one session, before the bursts. */
  base: { status: number; ms: number };
  load: { requests: number; ok: number; errors: Record<string, number>; p50: number | null; p95: number | null; loggedOut?: number };
}

export interface LoginsAtOnce {
  role: string;
  /** parallel = the account really logged in n times at once; shared = one login, n places. */
  mode: 'parallel' | 'shared';
  attempted: number;
  ok: number;
  p50: number | null;
  p95: number | null;
  /** Sessions still logged in after all of them were open. */
  stillLoggedIn: number;
}

export interface ConcurrencyReport {
  sessions: number;
  rounds: number;
  requests: number;
  rps: number;
  durationMs: number;
  /** Why the bursts stopped early, if they did. */
  stopped?: string;
  logins: LoginsAtOnce[];
  targets: TargetResult[];
}

/** What logging in several times at once showed, for one account: `alone` is one login after
 *  another, made when some were lost — whether each worked on its own, and whether the second
 *  ended the first. "Logins fail when made together" needs a lone login that works: when the lone
 *  logins fail too, nothing can be said about logging in together. */
export function loginsTogether(r: { shared: boolean; attempted: number; ok: number; still: number; alone?: { works: boolean; endsFirst: boolean } }): { loginFails: boolean; singleSession: boolean } {
  const oneSession = !!r.alone?.works && r.alone.endsFirst;
  return {
    loginFails: !r.shared && r.ok < r.attempted && !oneSession && !!r.alone?.works,
    singleSession: oneSession || (r.ok > 1 && r.still < r.ok),
  };
}

export interface ConcurrencyFinding {
  candidate: DetectorCandidate;
  url: string;
  role?: string;
}

export interface ConcurrencyOptions {
  session: BrowserSession;
  envType: 'production' | 'test';
  /** Wanted sessions per account (and for visitors); capped by the environment's limit. */
  sessions: number;
  rounds?: number;
  roles: Map<string, RoleSession>;
  /** Key pages tested in the scan (url + account), and the API inventory. */
  pages: { url: string; role?: string }[];
  endpoints: ApiEndpoint[];
  /** A visitor context (site headers, private-address policy already applied). */
  visitorContext: () => Promise<BrowserContext>;
  /** Headers the site needs on every request (firewall bypass, staging password). */
  siteHeaders: Record<string, string>;
  /** Time budget for the whole test. */
  budgetMs?: number;
  onProgress?: (message: string) => void;
}

const MAX_TARGETS = { page: 12, api: 15 };

function pct(sorted: number[], p: number): number | null {
  if (!sorted.length) return null;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))]!;
}

const sec = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

/** What the test will touch: key pages and the GET endpoints that answered, never a risky address. */
export function pickTargets(pages: { url: string; role?: string }[], endpoints: ApiEndpoint[]): ConcurrencyTarget[] {
  const safe = (url: string) => !loggedInUrlRisk(url) && !url.includes('=redacted');
  const out: ConcurrencyTarget[] = [];
  const seen = new Set<string>();
  for (const p of pages) {
    if (out.length >= MAX_TARGETS.page || !safe(p.url) || seen.has(`${p.role ?? ''} ${p.url}`)) continue;
    seen.add(`${p.role ?? ''} ${p.url}`);
    let label = p.url;
    try {
      label = new URL(p.url).pathname;
    } catch {
      // keep the full address as its label
    }
    out.push({ kind: 'page', url: p.url, label, ...(p.role ? { role: p.role } : {}) });
  }
  const apis = endpoints
    .filter((e) => e.method === 'GET' && Object.keys(e.statuses).some((s) => Number(s) < 400) && safe(e.sample))
    .sort((a, b) => b.calls - a.calls)
    .slice(0, MAX_TARGETS.api);
  for (const e of apis) {
    // An endpoint seen with an account is used by that account's sessions.
    const role = e.roles[0];
    out.push({ kind: 'api', url: e.sample, label: `GET ${e.path}`, ...(role ? { role } : {}) });
  }
  return out;
}

/** Spaces requests out so the whole test never goes over `rps`. */
function rateLimiter(rps: number) {
  const gap = 1000 / rps;
  let next = 0;
  return async () => {
    const now = Date.now();
    const at = Math.max(now, next);
    next = at + gap;
    if (at > now) await new Promise((r) => setTimeout(r, at - now));
  };
}

export async function runConcurrency(o: ConcurrencyOptions): Promise<{ report: ConcurrencyReport; findings: ConcurrencyFinding[] }> {
  const t0 = Date.now();
  const limits = CONCURRENCY_LIMITS[o.envType];
  const n = Math.max(2, Math.min(o.sessions, limits.sessions));
  const budgetMs = o.budgetMs ?? 4 * 60_000;
  const limit = rateLimiter(limits.rps);
  const targets = pickTargets(o.pages, o.endpoints).filter((t) => !t.role || o.roles.has(t.role));
  const report: ConcurrencyReport = { sessions: n, rounds: 0, requests: 0, rps: limits.rps, durationMs: 0, logins: [], targets: [] };
  const findings: ConcurrencyFinding[] = [];
  const contexts: BrowserContext[] = [];
  const byRole = new Map<string, BrowserContext[]>();

  try {
    // ---- 1. log in n times at once, per account; then check every session is still in ----
    for (const [role, run] of o.roles) {
      o.onProgress?.(`Logging in ${n} times at once as "${role}"…`);
      const many = await run.loginMany(o.session, n);
      contexts.push(...many.contexts);
      let still = 0;
      const live: BrowserContext[] = [];
      for (const ctx of many.contexts) {
        if (await run.alive(o.session, ctx).catch(() => false)) {
          still++;
          live.push(ctx);
        }
      }
      byRole.set(role, live);
      const ms = many.logins.map((l) => l.ms).sort((a, b) => a - b);
      const okCount = many.shared ? many.contexts.length : many.logins.filter((l) => l.ok).length;
      const entry: LoginsAtOnce = { role, mode: many.shared ? 'shared' : 'parallel', attempted: many.shared ? n : many.logins.length, ok: okCount, p50: pct(ms, 0.5), p95: pct(ms, 0.95), stillLoggedIn: still };
      report.logins.push(entry);
      const at = o.pages.find((p) => p.role === role)?.url ?? o.pages[0]?.url ?? '';
      // Logins lost or sessions dropped: one login after another tells a one-session-per-account
      // site (the second login ends the first) from logins that fail only when made together.
      let alone: { works: boolean; endsFirst: boolean } | undefined;
      if (!many.shared && (okCount < entry.attempted || still < okCount)) {
        const first = await run.loginMany(o.session, 1);
        const second = await run.loginMany(o.session, 1);
        contexts.push(...first.contexts, ...second.contexts);
        const works = !!(first.contexts[0] && second.contexts[0]);
        alone = { works, endsFirst: works && !(await run.alive(o.session, first.contexts[0]!).catch(() => false)) };
      }
      const seen = loginsTogether({ shared: many.shared, attempted: entry.attempted, ok: okCount, still, ...(alone ? { alone } : {}) });
      if (seen.loginFails) {
        findings.push({
          url: at,
          role,
          candidate: {
            detector: 'concurrency',
            ruleId: 'conc-login-fails',
            category: 'functional',
            severity: 'S3',
            oracle: 'purpose',
            deterministic: false,
            needsReview: true,
            title: `Logging in from several places at once fails for some ("${role}" account)`,
            locator: `login:${role}`,
            detail: `${entry.attempted - okCount} of ${entry.attempted} logins made at the same time with the correct password failed; one login alone works. It may be the site's protection against many logins — if real customers share an account (a team, a family), they will hit it.`,
          },
        });
      }
      if (seen.singleSession) {
        findings.push({
          url: at,
          role,
          candidate: {
            detector: 'concurrency',
            ruleId: 'conc-single-session',
            category: 'functional',
            severity: 'S4',
            oracle: 'explainability',
            deterministic: true,
            observation: true,
            title: `Logging in again ends the other sessions of the account ("${role}")`,
            locator: `login:${role}`,
            detail: `Logging in a second time ended the first session${okCount > still ? ` (after ${entry.attempted} logins at once, ${still} still worked)` : ''}. The site keeps one session per account — fine if intended, a surprise for people who use two devices.`,
          },
        });
      }
    }
    const visitors: BrowserContext[] = [];
    if (targets.some((t) => !t.role)) {
      for (let i = 0; i < n; i++) visitors.push(await o.visitorContext());
      contexts.push(...visitors);
    }
    const sessionsFor = (t: ConcurrencyTarget) => (t.role ? (byRole.get(t.role) ?? []) : visitors);

    // An account's request is not followed through redirects: a redirect to the login page (or a
    // 401 / 403) means its session ended — neither a page that worked nor one that failed.
    const get = async (ctx: BrowserContext, url: string, role?: string): Promise<{ status: number; ms: number; error?: string; loggedOut?: boolean }> => {
      await limit();
      report.requests++;
      const s = Date.now();
      try {
        const res = await ctx.request.get(url, { headers: o.siteHeaders, timeout: 20_000, maxRedirects: role ? 0 : 3, failOnStatusCode: false });
        const status = res.status();
        const location = res.headers()['location'];
        await res.dispose();
        const run = role ? o.roles.get(role) : undefined;
        const toLogin = !!run && !!location && status >= 300 && status < 400 && run.isLoggedOut(new URL(location, url).href, undefined, undefined, url);
        return { status, ms: Date.now() - s, ...(run && (toLogin || status === 401 || status === 403) ? { loggedOut: true } : {}) };
      } catch (e) {
        return { status: 0, ms: Date.now() - s, error: (e as Error).message.split('\n')[0] || 'failed' };
      }
    };

    // ---- 2. one request each, alone: the baseline ----
    const results = new Map<ConcurrencyTarget, TargetResult>();
    const usable = targets.filter((t) => sessionsFor(t).length);
    o.onProgress?.(`Measuring ${usable.length} pages and endpoints with one user…`);
    const baseLoggedOut = new Set<ConcurrencyTarget>();
    for (const t of usable) {
      const b = await get(sessionsFor(t)[0]!, t.url, t.role);
      if (b.loggedOut) baseLoggedOut.add(t);
      results.set(t, { ...t, base: { status: b.status, ms: b.ms }, load: { requests: 0, ok: 0, errors: {}, p50: null, p95: null } });
    }
    const ok = (s: number) => s > 0 && s < 400;
    // Only what worked alone (and still logged in) is worth testing together.
    const together = usable.filter((t) => ok(results.get(t)!.base.status) && !baseLoggedOut.has(t));

    // ---- 3. bursts: every session asks for the same thing at the same time ----
    const perRound = together.reduce((sum, t) => sum + sessionsFor(t).length, 0);
    const rounds = perRound ? Math.max(1, Math.min(o.rounds ?? 3, Math.floor((limits.requests - report.requests) / perRound))) : 0;
    const times = new Map<ConcurrencyTarget, number[]>();
    let refusals = 0;
    for (let r = 1; r <= rounds && !report.stopped; r++) {
      o.onProgress?.(`${n} users at once — round ${r} of ${rounds}…`);
      let failed = 0;
      let sent = 0;
      for (const t of together) {
        if (Date.now() - t0 > budgetMs) {
          report.stopped = `The time for this test (${Math.round(budgetMs / 60_000)} min) ran out.`;
          break;
        }
        const res = await Promise.all(sessionsFor(t).map((ctx) => get(ctx, t.url, t.role)));
        const tr = results.get(t)!;
        for (const x of res) {
          sent++;
          tr.load.requests++;
          if (x.loggedOut) {
            tr.load.loggedOut = (tr.load.loggedOut ?? 0) + 1;
          } else if (ok(x.status)) {
            tr.load.ok++;
            (times.get(t) ?? times.set(t, []).get(t)!).push(x.ms);
          } else {
            const k = x.status ? String(x.status) : x.error?.includes('Timeout') ? 'time-out' : 'no answer';
            tr.load.errors[k] = (tr.load.errors[k] ?? 0) + 1;
            if (x.status === 429 || x.status === 503) refusals++;
            else failed++;
          }
        }
        if (refusals >= 10) {
          report.stopped = 'The site started refusing requests (429 / 503): stopped so the test does not add to it.';
          break;
        }
      }
      report.rounds = r;
      if (!report.stopped && sent && failed / sent > 0.5) report.stopped = 'More than half of the requests failed in one round: stopped to protect the site.';
    }

    // ---- 4. what it means ----
    for (const t of together) {
      const tr = results.get(t)!;
      const ms = (times.get(t) ?? []).sort((a, b) => a - b);
      tr.load.p50 = pct(ms, 0.5);
      tr.load.p95 = pct(ms, 0.95);
      const failures = Object.entries(tr.load.errors)
        .filter(([k]) => k !== '429' && k !== '503')
        .reduce((sum, [, c]) => sum + c, 0);
      const where = `${t.kind === 'api' ? '' : 'Page '}${t.label}`;
      if (failures) {
        findings.push({
          url: t.url,
          ...(t.role ? { role: t.role } : {}),
          candidate: {
            detector: 'concurrency',
            ruleId: 'conc-errors',
            category: 'functional',
            severity: 'S2',
            oracle: 'purpose',
            deterministic: false,
            reproductions: failures,
            ...(failures >= 2 ? {} : { needsReview: true }),
            title: `Fails when several users use it at once: ${where}`,
            locator: t.url,
            detail: `Alone it answered HTTP ${tr.base.status}. With ${sessionsFor(t).length} users at the same time, ${failures} of ${tr.load.requests} requests failed (${Object.entries(tr.load.errors)
              .map(([k, c]) => `${k} ×${c}`)
              .join(', ')}).`,
          },
        });
      }
      const p95 = tr.load.p95;
      if (p95 !== null && p95 > 1000 && p95 > Math.max(3 * tr.base.ms, tr.base.ms + 1000)) {
        findings.push({
          url: t.url,
          ...(t.role ? { role: t.role } : {}),
          candidate: {
            detector: 'concurrency',
            ruleId: 'conc-slow',
            category: 'performance',
            severity: p95 > 5000 ? 'S3' : 'S4',
            oracle: 'users-desires',
            deterministic: false,
            observation: true,
            title: `Slows down sharply when several users use it at once: ${where}`,
            locator: t.url,
            detail: `Alone: ${sec(tr.base.ms)}. With ${sessionsFor(t).length} users at once: median ${sec(tr.load.p50 ?? 0)}, slowest 5% over ${sec(p95)}.`,
          },
        });
      }
    }
    const endedOn = [...results.values()].filter((tr) => tr.load.loggedOut);
    if (endedOn.length) {
      const total = endedOn.reduce((sum, tr) => sum + (tr.load.loggedOut ?? 0), 0);
      findings.push({
        url: endedOn[0]!.url,
        ...(endedOn[0]!.role ? { role: endedOn[0]!.role } : {}),
        candidate: {
          detector: 'concurrency',
          ruleId: 'conc-sessions-ended',
          category: 'functional',
          severity: 'S3',
          oracle: 'explainability',
          deterministic: false,
          needsReview: true,
          title: 'Sessions ended while several users were using the site',
          locator: endedOn.map((x) => x.label).join(', '),
          detail: `${total} request(s) of logged-in sessions got the login page or "not allowed" (401 / 403) instead of the page, on: ${endedOn.map((x) => x.label).join(', ')}. It can be the site's session policy (short sessions, one session per account) — or sessions lost when several users are active. Those requests are not counted as failures.`,
        },
      });
    }
    const limited = [...results.values()].filter((tr) => tr.load.errors['429']);
    if (limited.length) {
      findings.push({
        url: limited[0]!.url,
        ...(limited[0]!.role ? { role: limited[0]!.role } : {}),
        candidate: {
          detector: 'concurrency',
          ruleId: 'conc-rate-limited',
          category: 'performance',
          severity: 'S4',
          oracle: 'explainability',
          deterministic: true,
          observation: true,
          title: 'The site refuses requests (HTTP 429) when several users are active at once',
          locator: limited.map((x) => x.label).join(', '),
          detail: `With ${n} users at once the site answered "too many requests" on: ${limited.map((x) => x.label).join(', ')}. Rate limits protect a site; check they do not hit real customers (an office behind one address, a busy sale).`,
        },
      });
    }
    report.targets = [...results.values()];
  } finally {
    for (const c of contexts) await c.close().catch(() => {});
    report.durationMs = Date.now() - t0;
  }
  return { report, findings };
}
