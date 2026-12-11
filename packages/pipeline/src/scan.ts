// The full scan pipeline (AI-free part of the plan, end to end):
//   0 gatekeeper  -> 1 discover pages (robots, sitemap, links) -> 2 profile the site
//   3 site-level checks (TLS, redirects, soft-404, robots, sitemap, favicon, broken links, headers)
//   4 page pass: LIGHT checks on every page + FULL browser pass on representative/critical
//     pages (screenshots, axe, responsive, performance, console/network, dead clicks)
//   5 group findings across pages -> 6 history (new/existing/regressed/fixed)
//   7 checklist -> verdict (code) -> scores -> 8 store pages, screenshots, findings, evidence
// With saved test logins (verified sites only), step 3b logs in as each account and adds the
// pages only that account can see; step 4 tests them logged in, logging in again if the site
// ends the session. The AI flow agent (checkout, sign-up journeys) plugs in after step 4.

import { readFileSync, realpathSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { analyzeApi, graphqlEndpoint, runSpecChecks, sweepChecks, type ApiCheck, type ApiEndpoint, type SpecCheckResult } from '@proov/api-testing';
import type { VaultKey } from '@proov/auth-kit';
import { computeVerdict, type ScanQuestion, type ScanShotFolder, type VerdictResult } from '@proov/core';
import { inboxAddress } from '@proov/core/inbox';
import { advisoriesFor, bounded, BrowserSession, browsersInScope, checkConditions, closeBrowsers, inBrowserScope, onBrowserActivity, refuseBrowsers, checkPhone, checkTimeZone, STAMP, TookTooLong, TZ_VISITORS, checkPrivacy, checkResilience, ENGINE_NAME, PHONE, recordPage, SCREENS, scanPageInBrowser, VIEWPORTS, type PageScanResult } from '@proov/browser';
import { describeStep, replayFlow, type FlowStep, type Pressed } from '@proov/replay';
import { crawlSite, isCriticalPath, normalizeUrl, routePattern, type CrawledPage, type CrawlOptions, type CrawlResult } from '@proov/crawler';
import { cancelScanJob, schema, type Db } from '@proov/db';
import { amountsOf, runPageDetectors, runSiteDetectors, type DetectorCandidate } from '@proov/detectors';
import { gatekeeperCheck } from '@proov/gatekeeper';
import { profileSite } from '@proov/profiler';
import { guardedFetch, isOnSite, isPrivateOrReservedHost, localFileRefusal } from '@proov/safety';
import type { Storage } from '@proov/storage';
import { and, desc, eq, inArray, ne, notInArray, sql } from 'drizzle-orm';
import { buildChecklist, checksRunOf, computeScores, tooLittleToScore, type ScanActivity } from './checklist.js';
import { FINISH_MARGIN_MS, ScanSteps, stepLabel, unfinishedRow, watchScan } from './scan-steps.js';
import { checkByAddress, MAX_OTHER_PLACES, openOnlyByAddress, placeFrom, placesAmong, sameAddress, tableOf, type Place, type PlacesTable } from './places.js';
import { enterApp, heldReason, heldReasonAr, leadsTo, scoutApp, staysRefusal, wayInAgain, type HeldWrites, type ScoutResult, type ScoutState } from './scout.js';
import { lockedOut } from './locked-out.js';
import { writeEnvironment } from './writes.js';
import { briefBasis, keepBrief, storedBrief, understandApp } from './understand.js';
import { crawlDrawn } from './drawn-pages.js';
import { askSkeptic } from './skeptic.js';
import { groupCandidates, type ScopedCandidate } from './findings.js';
import { engineGapFinding, missingIn } from './engine-gaps.js';
import { applyLessons, contextsOf } from './lessons.js';
import { classify, fixedSince, loadHistory } from './history.js';
import { loginsForScan, openCredentials, recordLoginResult, type TestInbox } from './logins.js';
import { pickFullPages } from './plan.js';
import { recheckFailedResources } from './recheck.js';
import { recheckOwnership } from './ownership.js';
import type { ScanOptions } from './project.js';
import { RoleSession, type RoleCredentials } from './role-session.js';
import { API_TOKEN_ROLE, apiTokenOf, BYPASS_HEADER, siteFetch, siteHeaders, testPhoneOf } from './site-access.js';
import { siteSecrets } from './site-secrets.js';
import { runSiteChecks, type SiteFacts } from './site-checks.js';
import { runConcurrency, type ConcurrencyReport } from './concurrency.js';
import { testForms, type FormReport } from './forms.js';
import { checkEmbeds, embedsIn } from './media-embeds.js';
import { speedChanges } from './speed-history.js';
import { listFlows, recordFlowRun, type FlowRunSummary } from './flows.js';
import { abstractFindings } from './abstract.js';
import { alsoFoundOf, changeBrief, changeComment, judgeApiPass, judgeFailure, MAX_PAGES, planChange, sameSite, withContradictions, type ChangeCheck, type ChangeCheckResult, type ChangeContext, type ChangePlan } from './change.js';
import { apiWriteRefusal, graphqlOutlineOf, graphqlReads, runApiChecks } from './api-checks.js';
import { authChanged, runAuthChecks } from './auth-checks.js';
import { runChecks, type CheckRun } from './checks-run.js';
import { journeyBudget, journeyRefusal, planJourneys } from './journeys.js';
import { ANSWER_WAIT_MS, answersFor, askQuestions, blockedJourneys, currentQuestions, foreseeQuestions, placeIn, placeQuestion, waitForAnswers, whichPlace, writeQuestions } from './questions.js';
import { plainWords } from './plain-text.js';
import { curate, dbLessonStore, makeGrader } from './curate.js';
import { postTicketComment, ticketForProject, trackerSiteFor, type CommentOnTicket, type FindTicket } from './issues.js';
import { aiTriage, type ModelGateway } from './triage.js';
import { valueDifferences } from './value-consistency.js';
import { aiVerify } from './verify.js';
import { compareLayouts, compareShots } from './visual.js';
import { giveScanBack, planFor } from './plan-limits.js';

export interface RunOptions {
  db: Db;
  storage: Storage;
  /** LOCAL_DEV_TRUST_TARGETS — treat targets as owner-verified (local dev only). */
  trustTargets: boolean;
  userAgent: string;
  defaults: { maxPages: number; maxFullPages: number };
  /** How Proov asks YouTube and Vimeo whether an embedded video still plays (tests pass their
   *  own: a scan must not depend on the internet in a test). Default: fetch. */
  videoFetch?: typeof fetch;
  /** Pages tested at the same time, each in its own browser (default 3). */
  pageConcurrency?: number;
  /** Opens saved site logins. Without it, logged-in testing is skipped (and the report says so). */
  vaultKey?: VaultKey;
  /** The test inbox for logins that get their sign-in codes or links by email. */
  inbox?: TestInbox;
  /** AI step: a fresh per-scan gateway (own budget, the site's organization's monthly allowance), told the site's saved secrets to strip from every prompt. Absent = AI off. */
  ai?: { makeGateway: (orgId: string, knownSecrets: string[]) => ModelGateway };
  /** How long nothing may move before a stuck browser is closed (IDLE_MS). */
  idleMs?: number;
  /** The scan's time limit: near it, what has not begun is skipped, so its results are still saved. */
  scanMaxMs?: number;
  /** How long a scan that asked waits for the answers (ANSWER_WAIT_MS). */
  answerWaitMs?: number;
  /** Reads the ticket a change names from the site's tracker (trackers' findTicket). Absent = not read. */
  findTicket?: FindTicket;
  /** Posts a change test's result on its ticket (trackers' commentOnIssueChecked). Absent = not posted. */
  commentOnTicket?: CommentOnTicket;
  /** The dashboard address of a scan's report, for links sent outside Proov. */
  reportUrl?: (scanId: string) => string;
}

/** How logging in as one saved test account went, for the report. */
export interface LoginCoverage {
  role: string;
  ok: boolean;
  message: string;
  /** Scout looked for the app behind this login: did it get in? */
  entered?: boolean;
  /** What the app is for, in Scout's words. */
  app?: string;
  landingUrl?: string;
  /** Pages only this account can see that were added to the scan. */
  pages: number;
  /** Links not opened while logged in (they would log out or change data). */
  skippedLinks: number;
  /** Times the site ended the session and Proov logged in again. */
  relogins: number;
}

export interface ScanSummary {
  scanId: string;
  status: 'done' | 'failed';
  verdict: VerdictResult | null;
  findingCount: number;
  pagesTested: number;
  error?: string;
}

export interface Progress {
  stage: string;
  percent: number;
  message: string;
  pagesDone?: number;
  pagesTotal?: number;
  /** Raw results so far (before grouping and verification). */
  issuesSoFar?: number;
  /** Last pages tested, newest first — the live feed on the progress screen. */
  recent?: { url: string; depth: 'full' | 'light' | 'html'; issues: number; error?: string }[];
  /** Pages being tested right now (parallel workers). */
  active?: string[];
  /** Every page of the run and where it is (the live page list). */
  pages?: { url: string; kind: string; state: 'queued' | 'testing' | 'done' | 'error'; issues: number; full: boolean; role?: string }[];
  /** The picture Proov took most recently, the page it shows and when. */
  liveShot?: string;
  liveUrl?: string;
  liveAt?: string;
}

interface PageWork {
  key: string;
  url: string;
  status: number;
  html: string | null;
  headers: Record<string, string>;
  title: string | null;
  pattern: string;
  skeleton: string;
  critical: boolean;
  representative: boolean;
  depth: number;
  foundBy: string;
  locale: string;
  full: boolean;
  result?: PageScanResult;
  notTestedReason?: string;
  tested: boolean;
  /** Screenshots already uploaded during the page pass (object-store keys). */
  savedShots?: { viewport: string; key: string }[];
  /** The page in another engine next to Chrome's at the same size (visual.ts compareLayouts). */
  engineLooks?: { engine: string; viewport: string; differentPercent: number; diffKey?: string }[];
  /** Raw results this page produced (live feed). */
  issues?: number;
  /** Tested logged in as this saved test account; undefined = as a visitor. */
  role?: string;
}

/** A crawled page, as work for the page pass. */
function workOf(p: CrawledPage, key: string): PageWork {
  return {
    key,
    url: p.url,
    status: p.status,
    html: p.html,
    headers: p.headers,
    title: p.title,
    pattern: p.pattern,
    skeleton: p.skeleton,
    critical: p.critical,
    representative: p.representative,
    depth: p.depth,
    foundBy: p.foundBy,
    locale: 'en',
    full: false,
    tested: false,
  };
}

const langOf = (html: string | null, fallback: string) =>
  (html?.match(/<html[^>]*\blang=["']?([a-zA-Z-]+)/i)?.[1]?.toLowerCase().split('-')[0]) ?? fallback;

// A page that failed to load once (timeout, connection reset) gets one more try in a fresh
// context before it is reported as not tested — the same "reproduce before you report" rule.
const LOAD_FAILURE = /page\.goto|net::|timed out after \d+s during load/;
/** Sessions that send each form together in the several-users-writing test (staging / test only). */
export const WRITE_TOGETHER_SESSIONS = 5;
type PageScanOpts = NonNullable<Parameters<typeof scanPageInBrowser>[2]>;
/** A page's browser result; `signedOut` when the account's session ended there and could not be renewed. */
type Browsed = PageScanResult & { signedOut?: true };

/** The page checks on what was kept of a page when its browser test failed. A page the account could not see signed
 *  in gets none: what was kept is a sign-in screen or a script's empty shell, which says nothing about that page. */
export function keptHtmlChecks(html: string, at: Parameters<typeof runPageDetectors>[1], r: Pick<Browsed, 'signedOut'>): DetectorCandidate[] {
  return r.signedOut ? [] : runPageDetectors(html, at);
}
async function scanWithRetry(session: BrowserSession, url: string, o: PageScanOpts): Promise<PageScanResult> {
  const first = await scanPageInBrowser(session, url, o);
  if (!first.error || !LOAD_FAILURE.test(first.error)) return first;
  const second = await scanPageInBrowser(session, url, o);
  return second.error ? { ...second, error: `${second.error} (also failed on retry)` } : second;
}

const viewportOf = (c: DetectorCandidate) => c.viewport ?? (/at mobile/.test(c.title) ? 'mobile' : /at tablet/.test(c.title) ? 'tablet' : 'desktop');

/** A scan that cannot finish: failed with the reason the dashboard shows, and never charged. */
/** Someone asked to stop a scan: one waiting never begins, and one running ends early with what it found. */
export async function requestStop(db: Db, scanId: string): Promise<'stopped' | 'stopping' | 'finished'> {
  const [scan] = await db.select({ status: schema.scans.status }).from(schema.scans).where(eq(schema.scans.id, scanId));
  if (!scan || scan.status === 'done' || scan.status === 'failed') return 'finished';
  await db.update(schema.scans).set({ stopRequestedAt: new Date() }).where(eq(schema.scans.id, scanId));
  if (scan.status !== 'queued') return 'stopping';
  const why = 'You stopped the scan before it began.';
  await cancelScanJob(db, scanId, why);
  await failScan(db, scanId, why);
  return 'stopped';
}

export async function failScan(db: Db, scanId: string, msg: string): Promise<void> {
  const [failed] = await db
    .update(schema.scans)
    .set({ status: 'failed', error: msg, finishedAt: new Date(), progress: { stage: 'failed', percent: 100, message: msg } })
    // A scan already done or failed keeps its result and its reason.
    .where(and(eq(schema.scans.id, scanId), notInArray(schema.scans.status, ['done', 'failed'])))
    .returning({ id: schema.scans.id });
  if (failed) await giveScanBack(db, scanId);
}

/** Longest the cookie-consent check, or the outage check of one page, may take: Playwright gives
 *  some calls no limit of their own (bounded.ts). */
const OUTSIDE_CHECK_MS = 300_000;

/** Share of a page (percent) with nothing like it in Chrome's picture, from which another engine's
 *  picture is reported (for review): below it, the comparison is shown with the page only. */
export const ENGINE_LOOKS_DIFFERENT = 25;

/** The page's stored picture comparisons: since the last scan, and with other engines. */
function withEngines(
  since: { previousScanId: string; shots: { viewport: string; changedPercent: number; previousKey: string; diffKey?: string }[] } | null,
  p: { engineLooks?: { engine: string; viewport: string; differentPercent: number; diffKey?: string }[] },
  previousScanId: string | null,
) {
  if (!p.engineLooks?.length) return since;
  return { previousScanId: since?.previousScanId ?? previousScanId ?? '', shots: since?.shots ?? [], engines: p.engineLooks };
}

/** The address of a route written as "GET /api/invoices". */
const addressOfRoute = (origin: string, route: string) => `${origin}${route.split(' ')[1] ?? ''}`;

/** Scout's way in for one login, and what it means for test data: whether it is held, and what to tell the owner. */
async function scoutLogin(o: {
  gateway: ModelGateway | null;
  run: RoleSession;
  browser: BrowserSession;
  landing: string;
  startUrl: string;
  onSite: (u: string) => boolean;
  writes: boolean;
  refuse: (p: Pressed) => string | null;
  entryChoice: string | null;
  /** The scan's pages left for this account: how far the map may go. */
  pages: number;
  progress: () => Promise<unknown>;
}): Promise<{ scouted: ScoutResult | null; held: HeldWrites | null; notes: string[] }> {
  const { run, entryChoice } = o;
  const role = run.role;
  const notes: string[] = [];
  let held: HeldWrites | null = null;
  let scouted: ScoutResult | null = null;
  // Links lead a crawler only so far: the AI finds the way in and what is inside.
  if (o.gateway) {
    await o.progress();
    scouted = await scoutApp({
      gateway: o.gateway,
      browser: run.scoutBrowser(o.browser, o.refuse),
      landing: o.landing,
      origin: new URL(o.startUrl).origin,
      onSite: o.onSite,
      allowWrites: o.writes,
      choose: entryChoice,
      maxScreens: o.pages,
      log: (m) => console.warn(`[scout] ${role}: ${m}`),
    });
    // A card's date or count may change during a scan: the AI then finds the way in again from the new login.
    const reenter = wayInAgain({
      gateway: o.gateway,
      origin: new URL(o.startUrl).origin,
      onSite: o.onSite,
      allowWrites: o.writes,
      choose: entryChoice,
      log: (m) => console.warn(`[login] ${role}, getting in again: ${m}`),
    });
    if (scouted.entered) run.enteredApp(scouted, { writes: o.writes, refuse: o.refuse, reenter });
    else {
      // Not inside, the account sits at a chooser or a popup, and a link there could lead anywhere.
      held = { role, chose: scouted.chose ?? 'the way in', why: 'outside' };
      notes.push(`Logged in as "${role}", but Proov could not get into the app (${scouted.why ?? 'it did not find the way'}), so it sent no test data there.`);
    }
    if (scouted.mapStopped) notes.push(`Proov stopped looking around the app as "${role}" early: ${scouted.mapStopped}`);
    // A choice moves the account even when the way in stopped after it: test data waits for the owner's word.
    if (scouted.chose && !scouted.named) {
      held ??= { role, chose: scouted.chose, why: 'self-chosen' };
      notes.push(`Proov went into "${scouted.chose}" as "${role}" to test it, and sent no test data there, as you have not named it under Sites → Logins.`);
    }
  }
  // The owner named where test data may go, and Proov did not see itself choose it: nothing is sent.
  if (entryChoice && !scouted?.named && !scouted?.chose) {
    held ??= { role, chose: entryChoice, why: 'unconfirmed' };
    notes.push(`You named "${entryChoice}" for "${role}", but Proov ${scouted ? 'made no choice on its way in' : 'did not look for the way in this time'}, so it could not confirm it was there, and sent no test data.`);
  }
  return { scouted, held, notes };
}

export async function runScan(scanId: string, opts: RunOptions): Promise<ScanSummary> {
  const browsers = browsersInScope();
  if (!browsers) return inBrowserScope(new Set(), () => runScan(scanId, opts));
  const { db, storage } = opts;
  const [scan] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
  if (!scan || !scan.target) throw new Error(`scan ${scanId} not found`);
  const target = scan.target;
  const so = (scan.options ?? {}) as ScanOptions;
  const [site] = await db.select({ orgId: schema.projects.orgId }).from(schema.projects).where(eq(schema.projects.id, scan.projectId));
  if (!site) throw new Error(`site of scan ${scanId} not found`);
  // The plan's pages per scan bound the scanner's default too, whichever way the scan was queued.
  const pageLimit = (await planFor(db, site.orgId)).pagesPerScan;
  const maxPages = so.onlyPage ? 1 : Math.min(so.maxPages ?? opts.defaults.maxPages, pageLimit ?? Infinity);
  const maxFull = so.maxFullPages ?? opts.defaults.maxFullPages;
  const useBrowser = so.browser !== false;
  const lightBrowser = useBrowser && so.lightBrowser !== false;
  const envType = so.envType ?? 'production';
  const isFile = !/^https?:\/\//i.test(target);
  // One gateway, so every AI step of this scan draws on the same budget and the same month.
  const madeGateway = opts.ai ? opts.ai.makeGateway(site.orgId, opts.vaultKey ? await siteSecrets(db, opts.vaultKey, scan.projectId) : []) : null;
  const steps = new ScanSteps(
    () => stepChanged(),
    Date.now,
    () => doubtCutStep(),
  );
  // A model thinking is the scan working, so the watchdog hears about each call.
  const gateway: ModelGateway | null = madeGateway && {
    run: async (req) => {
      steps.touch();
      try {
        return await madeGateway.run(req);
      } finally {
        steps.touch();
      }
    },
  };

  let lastWrite = 0;
  let stage = 'start';
  let shown: Progress = { stage: 'start', percent: 0, message: '' };
  let rawResults = () => shown.issuesSoFar ?? 0;
  // The steps and the last activity go with every save; a page list stays once its pass is over.
  const withSteps = (): Record<string, unknown> => ({ ...shown, issuesSoFar: rawResults(), steps: steps.view(), activeAt: new Date(steps.lastActivity).toISOString(), ...(steps.stopping ? { stopping: steps.stopping } : {}) });
  const progress = async (p: Progress, force = false) => {
    stage = p.stage;
    steps.touch();
    // Worked out here, so the bar only ever moves forward, whatever a step says about itself.
    shown = { ...shown, ...p, stage: steps.during ? 'steps' : p.stage, percent: Math.max(shown.percent, steps.during ? steps.percent() : p.percent) };
    const now = Date.now();
    if (!force && now - lastWrite < 600) return;
    lastWrite = now;
    const write = db.update(schema.scans).set({ progress: withSteps() }).where(eq(schema.scans.id, scanId));
    if (force) return void (await write);
    // A passing update (fired from the crawler, logins and forms without waiting): if the database
    // is briefly unreachable the dashboard just shows an older step; the scan carries on.
    await write.catch((e: unknown) => console.error(`[scan] progress of ${scanId} not saved: ${(e as Error).message}`));
  };
  const fail = async (msg: string): Promise<ScanSummary> => {
    await failScan(db, scanId, msg);
    return { scanId, status: 'failed', verdict: null, findingCount: 0, pagesTested: 0, error: msg };
  };

  // Asked to stop, then restarted after a crash: nothing more goes to the site.
  if (scan.stopRequestedAt) return await fail('You stopped the scan before it finished.');
  // Not a scan already stopped (past its time limit) or finished: that one stays as it is.
  const [started] = await db
    .update(schema.scans)
    .set({ status: 'running', startedAt: new Date(), error: null, questions: null })
    .where(and(eq(schema.scans.id, scanId), notInArray(schema.scans.status, ['done', 'failed'])))
    .returning({ id: schema.scans.id });
  if (!started) return { scanId, status: 'failed', verdict: null, findingCount: 0, pagesTested: 0, error: 'the scan was stopped or finished before this run began' };

  let stepStart = 0;
  let doubtCutStep = () => {};
  const stepChanged = () => {
    stepStart = rawResults();
    progress({ stage: 'steps', percent: 0, message: steps.current ? `${stepLabel(steps.current)}…` : shown.message }, true).catch((e: unknown) => console.warn(`[scan] progress of ${scanId} not saved: ${(e as Error).message}`));
  };
  const sessions: BrowserSession[] = [];
  let browserLaunchError: string | null = null;
  const engines = useBrowser ? (so.engines ?? []) : [];
  steps.ruleOut([
    ...(engines.includes('webkit') ? [] : (['safari'] as const)),
    ...(engines.includes('firefox') ? [] : (['firefox'] as const)),
    ...(so.change ? [] : (['checks', 'change-api', 'change-login'] as const)),
    ...(gateway && useBrowser ? [] : (['checks', 'journeys', 'understand', 'places'] as const)),
    ...(gateway && useBrowser && so.ask ? [] : (['answers'] as const)),
    ...(useBrowser ? [] : (['settings', 'times', 'privacy', 'outage', 'touch', 'forms', 'flows', 'amounts', 'many', 'phone-logins'] as const)),
  ]);
  onBrowserActivity(browsers, () => steps.touch());
  const stopWatching = watchScan(steps, {
    idleMs: opts.idleMs,
    softLimitAt: opts.scanMaxMs && opts.scanMaxMs > 2 * FINISH_MARGIN_MS ? Date.now() + opts.scanMaxMs - FINISH_MARGIN_MS : undefined,
    stopRequested: async () => {
      const [row] = await db.select({ at: schema.scans.stopRequestedAt }).from(schema.scans).where(eq(schema.scans.id, scanId));
      return !!row?.at;
    },
    openBrowsers: () => browsers.size,
    closeBrowsers: () => closeBrowsers(browsers),
    stopBrowsers: () => {
      refuseBrowsers(browsers);
      return closeBrowsers(browsers);
    },
    flush: async () => {
      await db.update(schema.scans).set({ progress: withSteps() }).where(and(eq(schema.scans.id, scanId), eq(schema.scans.status, 'running')));
    },
    log: (m) => console.warn(`[scan] ${scanId}: ${m}`),
  });
  try {
    // ---- 0. gatekeeper -------------------------------------------------------------------
    await progress({ stage: 'gatekeeper', percent: 2, message: 'Checking the site is safe and reachable…' }, true);
    const host = isFile ? '' : new URL(target).hostname;
    const privateTarget = !isFile && (host === 'localhost' || isPrivateOrReservedHost(host));
    const allowPrivate = privateTarget && opts.trustTargets;
    // What the site's owner gave us to get past its protection (firewall bypass header, staging
    // password): sent with every request to the site itself, never to other hosts.
    let access: Record<string, string> = {};
    const accessNotes: string[] = [];
    if (!isFile && opts.vaultKey) {
      try {
        access = await siteHeaders(db, opts.vaultKey, scan.projectId);
      } catch (e) {
        accessNotes.push(`The site's access settings (bypass header / staging password) could not be opened: ${(e as Error).message} — set them again in Sites → Access.`);
      }
    }
    const sf = siteFetch(access, target, guardedFetch({ allowPrivate }));
    const siteOpt = Object.keys(access).length ? { siteHeaders: { site: target, headers: access } } : {};
    const gate = await gatekeeperCheck(target, { allowPrivate, userAgent: opts.userAgent, fetchImpl: sf });
    await db.insert(schema.gatekeeperChecks).values({
      url: target,
      result: gate.verdict,
      reason: gate.reason ?? null,
      facts: gate as unknown as Record<string, unknown>,
    });
    if (gate.verdict === 'unsafe') return await fail(`Refused by the gatekeeper: ${gate.reason}`);
    if (gate.verdict === 'blocked') {
      const help =
        gate.reason === 'bot-protection'
          ? access[BYPASS_HEADER]
            ? ' — the firewall still blocks ProovBot even with the bypass header: check the skip rule in your firewall (Sites → Access shows the exact rule)'
            : " — add Proov's bypass header to your firewall's skip rule (Sites → Access)"
          : '';
      return await fail(`Could not scan: ${gate.reason}${help}`);
    }
    const startUrl = isFile ? target : (gate.finalUrl ?? target);
    // A start page that sends Proov to another site: what this site's owner allowed does not go with it.
    const movedAway = !isFile && !isOnSite(startUrl, target);
    if (movedAway) accessNotes.push(`The start page sent Proov to ${new URL(startUrl).host}, another site, so that site was tested as a visitor sees it: no test logins, forms or test data.`);

    // ---- 1. discover pages ---------------------------------------------------------------
    let crawl: CrawlResult | null = null;
    let pages: PageWork[];
    if (isFile) {
      // Asked of the API too: a scan queued some other way is refused here, before the file is read.
      const refused = localFileRefusal(target, opts.trustTargets === true);
      if (refused) return await fail(`Could not scan: ${refused}.`);
      // A link named like a page can point anywhere: what is read is the real file, and it must be a page itself.
      const abs = realpathSync(resolve(target));
      if (!statSync(abs).isFile() || localFileRefusal(abs, true)) return await fail(`Could not scan: ${target} is not a web page file on this machine.`);
      const html = readFileSync(abs, 'utf8');
      pages = [
        {
          key: 'p0',
          url: 'file://' + abs,
          status: 200,
          html,
          headers: {},
          title: html.match(/<title>([^<]*)<\/title>/i)?.[1]?.trim() ?? null,
          pattern: '/',
          skeleton: '',
          critical: true,
          representative: true,
          depth: 0,
          foundBy: 'start',
          locale: langOf(html, 'en'),
          full: false,
          tested: false,
        },
      ];
    } else {
      await progress({ stage: 'crawl', percent: 5, message: 'Discovering pages (robots.txt, sitemap, links)…' }, true);
      const crawlOpts: CrawlOptions = {
        fetchImpl: sf,
        maxPages,
        userAgent: opts.userAgent,
        shouldStop: () => steps.stopping !== null,
        onProgress: (d, t) =>
          void progress({ stage: 'crawl', percent: 5 + Math.round((25 * d) / Math.max(t, 1)), message: `Discovering pages… ${d} found`, pagesDone: d, pagesTotal: t }),
      };
      crawl = await crawlSite(startUrl, crawlOpts);
      // Pages drawn by scripts show their links only in a browser.
      if (useBrowser && !steps.stopping) crawl = (await crawlDrawn(startUrl, crawl, crawlOpts, { allowPrivate, ...siteOpt })) ?? crawl;
      pages = crawl.pages.map((p, i) => workOf(p, `p${i}`));
    }
    if (crawl?.robots.blocksProov) return await fail("The site's robots.txt opts out of ProovBot (User-agent: ProovBot / Disallow: /). Remove that rule to scan it.");
    // A backend with no pages: its API is what there is to test, so the scan goes on with the address alone.
    const apiOnly = pages.length === 0 && !!crawl?.startIsApi;
    if (apiOnly) pages = [{ key: 'p0', url: startUrl, status: 200, html: null, headers: {}, title: null, pattern: '/', skeleton: '', critical: true, representative: true, depth: 0, foundBy: 'start', locale: 'en', full: false, tested: false }];
    if (pages.length === 0) {
      if (crawl?.skippedByRobots.length) return await fail(`robots.txt does not allow any of the ${crawl.skippedByRobots.length} page(s) we found, so nothing was tested.`);
      return await fail(`No pages could be loaded${crawl?.startProblem ? `: ${crawl.startProblem}` : ''}.`);
    }
    const home = pages[0]!;
    const homeHtml = home.html ?? '';
    const homeOk = home.status === 200 && !!home.html;

    // ---- 2. profile ----------------------------------------------------------------------
    const profile = profileSite(homeHtml, pages.map((p) => p.url));
    for (const p of pages) p.locale = langOf(p.html, profile.primaryLocale);
    await db.update(schema.scans).set({ profile: profile as unknown as Record<string, unknown>, profiles: profile.profiles }).where(eq(schema.scans.id, scanId));

    // Test data goes only to a site whose owner's proof is still on it now, not only when they verified it.
    const owned = isFile || movedAway || opts.trustTargets ? null : await recheckOwnership(db, scan.projectId, { fetch: sf, userAgent: opts.userAgent });
    if (owned && !owned.ok) accessNotes.push(`Proov checked again that this site is its owner's before sending it test data and could not confirm it (${owned.detail}), so it was tested as a visitor sees it: no test logins, forms or test data. Verify the site again in Sites.`);
    const verified = isFile || (!movedAway && (opts.trustTargets || !!owned?.ok));
    const cands: ScopedCandidate[] = [];
    rawResults = () => cands.length;
    // A browser closed under a step can look like the site failing: a person judges what it found.
    doubtCutStep = () => {
      for (const c of cands.slice(stepStart)) c.needsReview = true;
    };
    const scope = (c: DetectorCandidate, p: { url: string; key: string; critical: boolean; locale: string; role?: string }, browser: string, viewport = 'desktop'): ScopedCandidate => ({
      ...c,
      pageUrl: p.url,
      pageKey: p.key,
      critical: p.critical,
      viewport,
      browser,
      locale: c.locale ?? p.locale,
      ...(p.role ? { role: p.role } : {}),
    });

    // ---- 3. site-level checks ------------------------------------------------------------
    let facts: SiteFacts | null = null;
    if (!isFile && crawl && !apiOnly) {
      await progress({ stage: 'site', percent: 32, message: 'Checking TLS, redirects, robots, sitemap and links…' }, true);
      const sc = await runSiteChecks(startUrl, crawl, homeHtml, opts.userAgent, sf, !!allowPrivate);
      facts = sc.facts;
      for (const c of sc.candidates) {
        const brokenUrl = c.ruleId === 'link-broken-internal' ? c.locator : null;
        const pw = brokenUrl ? pages.find((p) => p.url === brokenUrl) : null;
        cands.push(
          scope(c, { url: brokenUrl ?? home.url, key: pw?.key ?? home.key, critical: brokenUrl ? isCriticalPath(brokenUrl) : true, locale: home.locale }, 'http'),
        );
      }
      for (const c of runSiteDetectors(homeHtml, { url: startUrl, locale: home.locale, headers: home.headers })) {
        cands.push(scope(c, home, 'http'));
      }
    }

    // ---- 3b. logged-in area: log in with each saved test account, find its own pages -------
    const roles = new Map<string, RoleSession>();
    // The accounts the owner's answer moved into another of their places before the journeys and the forms.
    const movedRoles = new Set<string>();
    // The pages each such account found again inside the place it was moved to.
    const foundInPlace = new Map<string, Set<string>>();
    // A page of a moved account that it did not find again inside the named place: found in the first place, it may
    // show one of that place's records whatever its address looks like, so nothing is sent there or walked from it.
    const outOfPlace = (role: string | undefined, url: string) => !!role && movedRoles.has(role) && !foundInPlace.get(role)?.has(normalizeUrl(url) ?? url);
    const logins: LoginCoverage[] = [];
    // Scout chose a workspace by itself, could not confirm the owner's, or did not get in: no test data is sent.
    let heldWrites: HeldWrites | null = null;
    // Every login held so, by account: the hold lifts only when none is left.
    const heldAll: HeldWrites[] = [];
    // The lines of the screen where that place was chosen: what the owner's answer about a place is read against.
    let heldChooser: string[] = [];
    // What that screen offered besides the place chosen: the account's other places are picked among them.
    let heldOffered: string[] = [];
    // A run restarted after the scanner stopped (the queue tries a scan twice) sends nothing again:
    // what the first run wrote to the site is not written a second time.
    const wroteBefore = (scan.coverage as { writesBegan?: boolean } | null)?.writesBegan === true;
    // Getting into the app may need a write (a branch chosen by a form): only where this scan may write.
    const entryWrites = verified && (envType === 'test' || (so.submitForms === true && !wroteBefore));
    // What the lists Scout chose from offered besides: no later test presses them.
    const elsewhere: string[] = [];
    // The menus, dialogs and panels found inside the app, by account: the app map in the report, with their pictures.
    const appStates: (ScoutState & { role: string })[] = [];
    // The screens Scout read inside the app, by account, with the start of each: what the first questions come from.
    const appScreens: { role: string; url: string; lines: string[] }[] = [];
    // The accounts whose chooser offered other places, to be entered one by one once the scan's own tests are done.
    const placeRuns: { role: string; loginId: string; creds: RoleCredentials; main: Place; others: string[] }[] = [];
    let scoutRan = false;
    const loginNotes: string[] = [];
    // What a visitor sees: a page found behind a login that a visitor sees too is not that login's own.
    const publicPages = new Set((crawl?.pages ?? []).filter((p) => p.status === 200 && p.html).map((p) => normalizeUrl(p.finalUrl) ?? p.finalUrl));
    const isPublic = (u: string) => publicPages.has(normalizeUrl(u) ?? u);
    if (!isFile && crawl && so.logins !== false && !steps.stopping) {
      const saved = await loginsForScan(db, scan.projectId, so.roles, storage);
      const what = `Pages behind your ${saved.length === 1 ? `"${saved[0]?.role}" test login` : `${saved.length} test logins`}`;
      if (!saved.length) {
        /* no logins saved: visitor-only scan */
      } else if (!verified) {
        loginNotes.push(`${what} — test logins are only used on sites whose owner is verified.`);
      } else if (!useBrowser) {
        loginNotes.push(`${what} — logging in needs the browser pass.`);
      } else if (!opts.vaultKey) {
        loginNotes.push(`${what} — this worker has no vault key, so it cannot open saved logins.`);
      } else {
        const vaultKey = opts.vaultKey;
        const loginBrowser = new BrowserSession();
        try {
          await loginBrowser.open();
          for (const [ri, row] of saved.entries()) {
            const role = row.role;
            let creds: RoleCredentials;
            try {
              creds = openCredentials(row, vaultKey, opts.inbox);
            } catch (e) {
              const message = (e as Error).message;
              await recordLoginResult(db, row.id, { ok: false, message });
              logins.push({ role, ok: false, message, pages: 0, skippedLinks: 0, relogins: 0 });
              loginNotes.push(`Pages behind the "${role}" test login — ${message}.`);
              continue;
            }
            await progress({ stage: 'login', percent: 33, message: creds.kind === 'session' ? `Checking the saved session of "${role}"…` : `Logging in as "${role}"…` }, true);
            const run = new RoleSession(row.id, role, creds, { allowPrivate, ...siteOpt });
            const out = await run.login(loginBrowser);
            // A browser closed under it says nothing about the password.
            if (loginBrowser.isOpen) await recordLoginResult(db, row.id, out);
            if (!out.ok) {
              logins.push({ role, ok: false, message: out.message, pages: 0, skippedLinks: 0, relogins: 0 });
              loginNotes.push(`Pages behind the "${role}" test login — ${out.message}`);
              continue;
            }
            // The plan's pages per scan cover the whole scan: each test login adds only what is left.
            const room = pageLimit === null ? maxPages : Math.min(maxPages, pageLimit - pages.length);
            if (room <= 0) {
              logins.push({ role, ok: true, message: out.message, landingUrl: out.landingUrl, pages: 0, skippedLinks: 0, relogins: 0 });
              loginNotes.push(`Logged in as "${role}", but the plan's ${pageLimit} pages per scan were already used, so no pages behind this login were added.`);
              continue;
            }
            const { scouted, held, notes } = await scoutLogin({
              gateway: so.onlyPage ? null : gateway,
              run,
              browser: loginBrowser,
              landing: out.landingUrl,
              startUrl,
              onSite: (u) => isOnSite(u, target),
              writes: entryWrites,
              refuse: journeyRefusal,
              entryChoice: row.entryChoice,
              pages: room,
              progress: () => progress({ stage: 'login', percent: 34, message: `Logged in as "${role}" — finding the way into the app…` }, true),
            });
            // The account's other places, read once from all its choosers offered besides (a chooser also offers "Create
            // organization" or "Sign out"): the place question offers them, the places pass goes into each, and no link
            // that names one is followed. When they cannot be read, no link that names anything else offered is followed.
            const others = gateway && scouted?.elsewhere?.length ? await placesAmong(gateway, scouted.elsewhere).catch((e: unknown) => (console.warn(`[scan] the other places "${role}" is offered could not be read: ${(e as Error).message.split('\n')[0]}`), null)) : [];
            if (!heldWrites && held) {
              heldChooser = scouted?.chooser ?? [];
              heldOffered = others ?? [];
            }
            heldWrites ??= held;
            if (held) heldAll.push(held);
            loginNotes.push(...notes);
            if (scouted) {
              scoutRan = true;
              elsewhere.push(...(scouted.elsewhere ?? []));
              appStates.push(...scouted.states.map((st) => ({ ...st, role })));
              appScreens.push(...scouted.screens.flatMap((sc) => (sc.lines?.length ? [{ role, url: sc.url, lines: sc.lines }] : [])));
            }
            await progress({ stage: 'login', percent: 34, message: `Logged in as "${role}" — finding the pages this account can see…` }, true);
            const found = await run.discover(loginBrowser, {
              startUrl,
              ...(scouted?.screens.length ? { alsoOpen: scouted.screens.map((s) => s.url) } : {}),
              ...(so.onlyPage ? { only: target } : {}),
              maxPages: room,
              userAgent: opts.userAgent,
              isPublic,
              fetchImpl: sf,
              ...(scouted?.elsewhere?.length ? { leadsAway: leadsTo(others ?? scouted.elsewhere) } : {}),
              onProgress: (d, t) => void progress({ stage: 'login', percent: 34, message: `Pages as "${role}"… ${d} found`, pagesDone: d, pagesTotal: t }),
            });
            // A page a visitor already saw is left out — except under "This page": a single-page
            // app answers its address with the same shell for everyone, and the logged-in view of
            // that address is exactly what was asked for.
            const mine = found.crawl.pages.filter((p) => p.status === 200 && p.html && !run.isLoggedOut(p.finalUrl, p.html ?? undefined, undefined, p.url) && (so.onlyPage || !isPublic(p.finalUrl)));
            const work: PageWork[] = mine.map((p, i) => ({
              key: `r${ri}-${i}`,
              url: p.url,
              status: p.status,
              html: p.html,
              headers: p.headers,
              title: p.title,
              pattern: p.pattern,
              skeleton: p.skeleton,
              critical: p.critical,
              representative: p.representative,
              depth: p.depth,
              foundBy: `login:${role}`,
              locale: langOf(p.html, profile.primaryLocale),
              full: false,
              tested: false,
              role,
            }));
            const fullRole = new Set(work[0] ? pickFullPages(work, work[0], maxFull).map((p) => p.key) : []);
            for (const p of work) p.full = fullRole.has(p.key);
            pages.push(...work);
            roles.set(role, run);
            // What went wrong on a press while mapping, put on the page it happened on, with the presses that reach it.
            for (const problem of scouted?.problems ?? []) {
              const at = work.find((x) => routePattern(x.url) === routePattern(problem.url)) ?? work[0] ?? home;
              const reach = problem.steps.map(describeStep).join(' › ');
              cands.push(scope({ ...problem.candidate, detail: [problem.candidate.detail, `Reached by: ${reach}, on ${problem.url}.`].filter(Boolean).join(' ') }, { ...at, url: problem.url, role }, 'chromium'));
            }
            if (scouted?.entered && scouted.chose && scouted.elsewhere?.length) {
              if (entryWrites && creds.kind === 'password') placeRuns.push({ role, loginId: row.id, creds, main: placeFrom(scouted.chose, scouted, { named: false }), others: others ?? [] });
              else if (entryWrites) loginNotes.push(`As "${role}", Proov tested "${scouted.chose}" only: a pasted session cannot be signed in again for each place, and switching it would switch the browser it came from.`);
              else loginNotes.push(`As "${role}", Proov tested "${scouted.chose}" only: entering another of the account's places sends a request, which this scan does not send. Scan it as Staging / test to compare every place.`);
            }
            const wentIn = scouted?.entered && scouted.steps.length ? ` Proov then went in: ${scouted.steps.map(describeStep).join(', ')}.` : '';
            logins.push({ role, ok: true, message: `${out.message}${wentIn}`, landingUrl: run.outcome?.landingUrl ?? out.landingUrl, pages: work.length, skippedLinks: found.crawl.skipped.length, relogins: 0, ...(scouted ? { entered: scouted.entered } : {}), ...(scouted?.app ? { app: scouted.app } : {}) });
            if (found.offSite && !so.onlyPage) {
              loginNotes.push(`After logging in as "${role}" the site opened ${new URL(out.landingUrl).host}, a different address than ${host} — scan that address as its own site to test it.`);
            }
            if (found.crawl.skipped.length) {
              const eg = found.crawl.skipped.find((x) => x.reason !== 'is the login page') ?? found.crawl.skipped[0]!;
              loginNotes.push(`${found.crawl.skipped.length} link(s) were not opened while logged in as "${role}" because they would log out or change data (e.g. ${eg.url}).`);
            }
            const away = found.crawl.namedAway;
            if (away.length) loginNotes.push(`${away.length} page(s) named after another of the account's organizations were left out as "${role}" (e.g. ${away[0]!.url}, which ${away[0]!.reason}).`);
            // Opened before a link named it: the account may be in that other place now, so nothing is sent as it.
            const strayed = away.find((x) => x.opened);
            if (strayed && entryWrites) {
              const h: HeldWrites = { role, chose: scouted?.chose ?? 'the way in', why: 'strayed' };
              heldWrites ??= h;
              heldAll.push(h);
              loginNotes.push(`Finding pages as "${role}", Proov opened ${strayed.url} before it saw a link naming it after another organization; opening it may have moved the account there, so this scan sent no test data as "${role}".`);
            }
          }
        } catch (e) {
          loginNotes.push(`Pages behind your test logins — the login browser failed: ${(e as Error).message.split('\n')[0]}`);
        } finally {
          await loginBrowser.close().catch(() => undefined);
        }
      }
    }

    let writeEnv = writeEnvironment(envType, { verified, held: !!heldWrites });
    // What only the owner knows is asked now, while the pages are tested: the organization a test scan chose by itself,
    // and what the screens Scout saw leave open, with answers to pick. Answers that come before the journeys and the
    // forms are used by them in this scan.
    let asking: { at: number } | null = null;
    let questions: ScanQuestion[] = [];
    // The organization the owner named while the scan ran: nothing more needs naming for that login.
    let placeNamed: { role: string; name: string; here: boolean } | null = null;
    // The answer about it was read: it is not read, or acted on, twice.
    let placeSettled = false;
    // What came of it before the journeys: shown with them, as it decides whether they saved anything.
    const placeNotes: string[] = [];
    const placeHeld = so.ask && gateway && heldWrites?.why === 'self-chosen' && envType === 'test' && !wroteBefore ? heldWrites : null;
    // The main journeys run when asked for, or by default on a whole-site scan.
    const journeysAsked = so.journeys ?? (!so.change && !so.onlyPage);
    const journeysOn = !!gateway && useBrowser && !isFile && verified && journeysAsked;
    const foreseen =
      so.ask && gateway && journeysOn && scoutRan
        ? await foreseeQuestions(gateway, {
            app: logins.flatMap((l) => (l.app ? [l.app] : [])),
            pages: pages.filter((p) => p.role).map((p) => ({ url: p.url, title: p.title ?? null, ...(p.role ? { role: p.role } : {}) })),
            screens: appScreens,
            opens: appStates.flatMap((st) => (st.lines?.length ? [{ role: st.role, url: st.url, path: st.steps.map(describeStep), lines: st.lines }] : [])),
          })
        : [];
    const first = [...(placeHeld && gateway ? [placeQuestion(placeHeld, heldOffered)] : []), ...foreseen];
    if (first.length) {
      questions = await askQuestions(db, scanId, first);
      asking = { at: Date.now() };
      await progress({ stage: 'login', percent: 35, message: `Proov has ${first.length === 1 ? 'a question' : `${first.length} questions`} for you on this page; it keeps testing while you answer.` }, true);
    }
    // What the answer names, once given: "the first one" or a typo is read against the chooser's own lines, and what it
    // is taken to mean is kept on the login instead.
    const readPlace = async (qs: ScanQuestion[], notes: string[]): Promise<typeof placeNamed> => {
      const asked = qs.find((q) => q.kind === 'place' && q.answer && q.role === placeHeld?.role);
      const said = asked?.answer;
      if (!said || !placeHeld || !gateway || placeSettled) return null;
      placeSettled = true;
      // Only a place the question offered: a line of the chooser such as "Create organization" is never taken for one.
      const offered = asked.options.length ? asked.options : [placeHeld.chose];
      // Exactly one of them: "Acme - Staging" also names "Acme", and the two are different places.
      const line = placeIn(said, offered) ? said : await whichPlace(gateway, said, heldChooser, offered);
      const meant = line ? placeIn(line, offered) : null;
      if (meant !== said) {
        await db.update(schema.siteLogins).set({ entryChoice: meant, updatedAt: new Date() }).where(and(eq(schema.siteLogins.projectId, scan.projectId), eq(schema.siteLogins.role, placeHeld.role)));
        if (!meant || plainWords(meant) !== plainWords(said)) notes.push(meant ? `You answered "${said}"; Proov took it to mean "${meant}", as the organization screen shows it.` : `Proov could not tell which organization "${said}" means among those the account is offered, so it kept nothing; the next scan asks again.`);
      }
      if (!meant) return null;
      return { role: placeHeld.role, name: meant, here: plainWords(meant) === plainWords(placeHeld.chose) };
    };
    const elsewhereNamed = (named: NonNullable<typeof placeNamed>, why: string) =>
      `You named "${named.name}" as the organization to test in as "${named.role}". This scan was in "${placeHeld?.chose ?? 'another one'}"${why}, so it created nothing there; the next scan goes to "${named.name}".`;
    // Named before the journeys and the forms, another of the account's places is gone into now: the account signs in
    // afresh and the AI takes it there, confirmed by the page's own words, and every later login takes that way in.
    const moveInto = async (named: NonNullable<typeof placeNamed>, notes: string[]): Promise<boolean> => {
      const run = roles.get(named.role);
      const fresh = run?.fresh();
      if (!run || !fresh || !gateway || !entryWrites) {
        notes.push(elsewhereNamed(named, run && !fresh ? ' and a pasted session cannot be signed in again to go into another' : ''));
        return false;
      }
      await progress({ stage: 'browser', percent: 86, message: `Going into "${named.name.slice(0, 60)}" as "${named.role}", as you said…` }, true);
      const mb = new BrowserSession();
      try {
        await mb.open();
        const out = await fresh.login(mb);
        const origin = new URL(startUrl).origin;
        const onSite = (u: string) => isOnSite(u, target);
        const tested = pages.filter((p) => p.role === named.role);
        const inside = out.ok ? await scoutApp({ gateway, browser: fresh.scoutBrowser(mb, journeyRefusal), landing: out.landingUrl, origin, onSite, allowWrites: entryWrites, choose: named.name, maxScreens: Math.max(1, tested.length), checks: false, log: (m) => console.warn(`[scan] ${named.role} going into ${named.name}: ${m}`) }) : null;
        if (!inside?.entered || !inside.state || inside.named !== true) {
          const why = !out.ok ? out.message : (inside?.why ?? `it was not seen choosing "${named.name}"`);
          notes.push(elsewhereNamed(named, `, and Proov could not go into "${named.name}" (${why.slice(0, 200)})`));
          return false;
        }
        // The pages found so far were found in the first place: their addresses lead to it when the place is part of them.
        const was = run.outcome?.landingUrl;
        if (!was || !inside.landing || !sameAddress(was, inside.landing)) {
          notes.push(elsewhereNamed(named, `, and the app shows "${named.name}" at another address (${inside.landing ?? 'unknown'}, not ${was ?? 'unknown'}), so the pages Proov found may belong to "${placeHeld?.chose ?? 'the first one'}"`));
          return false;
        }
        // Its pages, found again from inside the named place by the new login: the only ones its forms and journeys use
        // from now on. The scan's login takes the new way in only once they are found.
        const way = { writes: entryWrites, refuse: journeyRefusal, reenter: wayInAgain({ gateway, origin, onSite, allowWrites: entryWrites, choose: named.name }) };
        fresh.enteredApp(inside, way);
        const away = [...(placeHeld ? [placeHeld.chose] : []), ...heldOffered].filter((x) => plainWords(x) !== plainWords(named.name));
        const again = await fresh.discover(mb, { startUrl, alsoOpen: inside.screens.map((x) => x.url), maxPages: Math.max(1, tested.length), userAgent: opts.userAgent, isPublic, fetchImpl: sf, leadsAway: leadsTo(away) });
        const strayed = again.crawl.namedAway.find((x) => x.opened);
        if (strayed) {
          notes.push(elsewhereNamed(named, `, and inside "${named.name}" Proov opened ${strayed.url} before it saw a link naming it after another organization, which may have moved the account there`));
          return false;
        }
        const seenThere = new Set(again.crawl.pages.filter((p) => p.status === 200 && p.html && !fresh.isLoggedOut(p.finalUrl, p.html ?? undefined, undefined, p.url)).map((p) => p.url));
        const both = tested.filter((p) => seenThere.has(p.url)).length;
        if (!both) {
          notes.push(elsewhereNamed(named, `, and inside "${named.name}" Proov found none of the ${tested.length} page(s) it had tested as "${named.role}"`));
          return false;
        }
        run.enteredApp(inside, way);
        foundInPlace.set(named.role, seenThere);
        // No later test presses the way back to where the scan was: the lists stay shared by every login, so nothing is
        // taken off them.
        elsewhere.push(...(placeHeld ? [placeHeld.chose] : []), ...(inside.elsewhere ?? []));
        movedRoles.add(named.role);
        const rest = tested.length - both;
        notes.push(`You named "${named.name}", so Proov signed in again as "${named.role}" and went into it before its journeys and forms: any test data they send goes there. The pages tested before that were seen in "${placeHeld?.chose ?? 'the organization it chose'}"${rest ? `; ${rest} of those ${tested.length} were not found inside "${named.name}", so no journey or form used them` : ''}.`);
        return true;
      } catch (e) {
        notes.push(elsewhereNamed(named, `, and going into "${named.name}" failed (${(e as Error).message.split('\n')[0]})`));
        return false;
      } finally {
        await mb.close().catch((e: unknown) => console.warn(`[scan] closing the browser that went into "${named.name}" failed: ${(e as Error).message}`));
      }
    };
    if (envType === 'test' && !verified) accessNotes.push('This scan was set to Staging / test, but the site’s owner is not verified, so Proov sent it no test data.');
    const apiToken = so.change && opts.vaultKey ? await apiTokenOf(db, opts.vaultKey, scan.projectId) : null;
    const savedPhone = opts.vaultKey ? await testPhoneOf(db, opts.vaultKey, scan.projectId) : null;

    // ---- 3c. a change to test: the pages and checks that prove it (change.ts). After the logins, so
    // the plan knows the pages behind them ------------------------------------------------------
    let change: { ctx: ChangeContext; plan: ChangePlan; notes: string[] } | null = null;
    if (so.change && !isFile) {
      await progress({ stage: 'plan', percent: 31, message: 'Reading the change and planning its checks…' }, true);
      const ctx: ChangeContext = { ...so.change };
      const notes: string[] = [];
      // A ticket's webhook may test a staging site while the ticket lives in another site's tracker.
      ctx.trackerProjectId = await trackerSiteFor(db, scan.projectId, ctx.trackerProjectId);
      if (!ctx.ticket && ctx.refTexts?.length && opts.findTicket && opts.vaultKey) {
        const found = await ticketForProject(db, opts.vaultKey, ctx.trackerProjectId, ctx.refTexts, opts.findTicket);
        if (found && 'ticket' in found) {
          const { files, ...ticket } = found.ticket;
          ctx.ticket = ticket;
          if (files?.length && !ctx.files?.length) ctx.files = files;
        }
        else if (found) notes.push(found.note);
      }
      const roleNames = [...roles.keys(), ...(apiToken ? [API_TOKEN_ROLE] : [])];
      const origin = new URL(startUrl).origin;
      // The endpoints a past scan saw: the planner names real ones, and the page pass has not run yet.
      const [seenBefore] = await db.select({ coverage: schema.scans.coverage }).from(schema.scans).where(and(eq(schema.scans.projectId, scan.projectId), eq(schema.scans.status, 'done'), ne(schema.scans.id, scanId))).orderBy(desc(schema.scans.createdAt)).limit(1);
      const endpoints = ((seenBefore?.coverage as { api?: { endpoints?: { key: string }[] } } | null)?.api?.endpoints ?? []).map((e) => e.key);
      // A GraphQL API can say what it has: the planner names real operations, as it does real pages.
      const graphqlAt = verified ? graphqlEndpoint([...endpoints, ...(ctx.routes ?? [])].map((route) => addressOfRoute(origin, route)).concat(crawl?.startApi ? [`${origin}${crawl.startApi}`] : []), origin) : null;
      const graphql = gateway && graphqlAt ? await graphqlOutlineOf(sf, graphqlAt, target, opts.userAgent, apiToken) : [];
      const plan = gateway
        ? await planChange(gateway, ctx, { origin, pages: apiOnly ? [] : pages.map((p) => ({ url: p.url, ...(p.title ? { title: p.title } : {}), ...(p.role ? { role: p.role } : {}) })), roles: roleNames, endpoints, graphql, noPages: apiOnly })
        : { pages: (ctx.pages ?? []).filter((u) => u.startsWith(origin)), checks: [], note: 'AI is off (no Claude key), so the change was not read or planned; only the pages you named were tested.' };
      if (plan.note) notes.push(plan.note);
      if (apiOnly) [plan.pages, plan.checks] = [[], []];
      // The crawler's form of each address, so the plan's pages match the pages found.
      plan.pages = plan.pages.map((u) => normalizeUrl(u) ?? u);
      for (const c of plan.checks) c.startUrl = normalizeUrl(c.startUrl) ?? c.startUrl;
      // A page the plan needs that the crawl did not reach is opened on its own.
      for (const url of plan.pages.slice(0, MAX_PAGES * 2)) {
        if (pages.some((p) => p.url === url)) continue;
        const one = await crawlSite(url, { fetchImpl: sf, maxPages: 1, userAgent: opts.userAgent }).catch(() => null);
        const p0 = one?.pages[0];
        if (p0 && !pages.some((p) => p.url === p0.url)) pages.push({ ...workOf(p0, `p${pages.length}`), locale: langOf(p0.html, profile.primaryLocale) });
        else if (!p0) notes.push(`${url} could not be opened for the change test.`);
      }
      change = { ctx, plan, notes };
    }

    // Which pages get the full browser pass: a change's own pages first, then home, critical pages
    // and template representatives. A test account's pages were chosen with its login.
    const changeKeys = change && useBrowser ? pages.filter((p) => change.plan.pages.includes(p.url) && p.status === 200).map((p) => p.key) : [];
    const visitorPages = pages.filter((p) => !p.role);
    const fullKeys = new Set([...changeKeys, ...pickFullPages(visitorPages, home, useBrowser ? Math.max(0, maxFull - changeKeys.length) : 0).map((p) => p.key)]);
    for (const p of visitorPages) p.full = fullKeys.has(p.key);
    for (const p of pages) if (p.role && fullKeys.has(p.key)) p.full = true;


    // Screenshots are evidence, not results: if storage stays down after its retries, the scan
    // is still saved and the report says how many screenshots are missing.
    const shotErrors: string[] = [];
    const saveShot = async (key: string, body: Uint8Array): Promise<boolean> => {
      try {
        await storage.put(key, Buffer.from(body), 'image/jpeg');
        return true;
      } catch (e) {
        shotErrors.push((e as Error).message);
        return false;
      }
    };
    // Each menu, dialog and panel the map opened, as it looked: the report's app map shows them.
    const appMap = await Promise.all(
      appStates.map(async (st, i) => {
        const key = `scans/${scanId}/states/${i}.jpg`;
        const saved = st.shot ? await saveShot(key, st.shot) : false;
        return { role: st.role, url: st.url, kind: st.kind, path: st.steps.map(describeStep), ...(saved ? { shotKey: key } : {}) };
      }),
    );

    // ---- 4. page pass: several pages at once, each worker with its own browser -------------
    // A browser per worker (not one shared browser) so a page that wedges its browser can only
    // restart that worker's browser, never the pages other workers are testing.
    const testable = pages.filter((p) => p.status === 200 && p.html);
    for (const p of pages) if (!(p.status === 200 && p.html)) p.notTestedReason = p.status === 0 ? 'unreachable' : `HTTP ${p.status}`;
    // Nothing to test behind a refusal or a password: the scan could not run, which is no verdict on the site.
    const locked = apiOnly ? null : lockedOut(home, testable, { bypassHeader: !!access[BYPASS_HEADER], stagingPassword: !!access['authorization'] });
    if (locked) return await fail(`Could not scan: ${locked}`);
    const workerCount = Math.max(1, Math.min(opts.pageConcurrency ?? 3, testable.length));
    if (pages.some((p) => p.full) || lightBrowser) {
      for (let w = 0; w < workerCount; w++) {
        const s = new BrowserSession();
        try {
          await s.open();
          sessions.push(s);
        } catch (e) {
          browserLaunchError = (e as Error).message.split('\n')[0] || 'browser failed to start';
          break;
        }
      }
      if (!sessions.length) for (const p of pages) p.full = false;
    }
    const engineVersion = sessions[0]?.version() ?? null;
    const recent: NonNullable<Progress['recent']> = [];
    const active = new Set<string>();
    const pageStates = (): NonNullable<Progress['pages']> =>
      testable.map((p) => ({
        url: p.url,
        kind: p.pattern,
        state: active.has(p.url) ? 'testing' : !p.tested ? 'queued' : p.result?.error ? 'error' : 'done',
        issues: p.issues ?? 0,
        full: p.full,
        ...(p.role ? { role: p.role } : {}),
      }));
    const showPicture = (url: string, key: string) => {
      shown = { ...shown, liveShot: `/artifacts/${key}?at=${Date.now()}`, liveUrl: url, liveAt: new Date().toISOString() };
    };
    const showLive = async (url: string, body: Uint8Array) => {
      const key = `scans/${scanId}/live.jpg`;
      if (await saveShot(key, body)) showPicture(url, key);
    };
    let next = 0;
    let done = 0;
    const report = () =>
      progress(
        {
          stage: 'browser',
          percent: 35 + Math.round((25 * done) / Math.max(1, testable.length)),
          message: `Testing ${active.size || 1} page${active.size === 1 ? '' : 's'} at a time — ${done} of ${testable.length} done`,
          pagesDone: done,
          pagesTotal: testable.length,
          issuesSoFar: cands.length,
          recent,
          active: [...active],
          pages: pageStates(),
        },
        true,
      );

    // A page of a logged-in account is tested with that account's session. If it lands on the
    // login form, the site ended the session: log in again (shared by every worker) and retry.
    const browse = async (session: BrowserSession, p: PageWork, pageOpts: PageScanOpts): Promise<Browsed> => {
      const o = { ...pageOpts, ...siteOpt };
      const run = p.role ? roles.get(p.role) : undefined;
      if (!run?.state) return scanWithRetry(session, p.url, o);
      const gen = run.gen;
      const before = p.html ?? undefined;
      let r = await scanWithRetry(session, p.url, { ...o, storageState: run.state });
      if (r.error || !run.isLoggedOut(r.finalUrl, r.html, before, p.url)) return r;
      if (await run.relogin(session, gen)) r = await scanWithRetry(session, p.url, { ...o, storageState: run.state });
      if (r.error || !run.isLoggedOut(r.finalUrl, r.html, before, p.url)) return r;
      return { ...r, candidates: [], shots: [], signedOut: true, error: `the site logged the "${run.role}" test account out (the page showed the login form)` };
    };
    const fallbackHtml = (p: PageWork, r: Browsed) => keptHtmlChecks(p.html!, { url: p.url, locale: p.locale }, r);

    const testPage = async (p: PageWork, session: BrowserSession | null): Promise<ScopedCandidate[]> => {
      const found: ScopedCandidate[] = [];
      if (p.full && session) {
        const r = await browse(session, p, {
          locale: p.locale,
          allowPrivate: allowPrivate || isFile,
          screenshots: true,
          onShot: (body) => void showLive(p.url, body),
          exercise: verified ? { envType: writeEnv } : false,
        });
        p.result = r;
        if (r.error) {
          p.notTestedReason = `browser: ${r.error}`;
          p.full = false;
          for (const c of fallbackHtml(p, r)) found.push(scope(c, p, 'html'));
        } else {
          for (const c of runPageDetectors(r.html || p.html!, { url: p.url, locale: p.locale, headers: r.headers, ...(r.text ? { shownText: r.text } : {}) })) found.push(scope(c, p, 'chromium'));
          for (const c of r.candidates) found.push(scope(c, p, 'chromium', viewportOf(c)));
        }
      } else if (lightBrowser && session) {
        const r = await browse(session, p, { locale: p.locale, allowPrivate: allowPrivate || isFile, light: true });
        p.result = r;
        if (r.error) {
          p.notTestedReason = `browser: ${r.error}`;
          for (const c of fallbackHtml(p, r)) found.push(scope(c, p, 'html'));
        } else {
          for (const c of runPageDetectors(r.html || p.html!, { url: p.url, locale: p.locale, headers: r.headers, ...(r.text ? { shownText: r.text } : {}) })) found.push(scope(c, p, 'chromium'));
          for (const c of r.candidates) found.push(scope(c, p, 'chromium', viewportOf(c)));
        }
      } else {
        for (const c of runPageDetectors(p.html!, { url: p.url, locale: p.locale })) found.push(scope(c, p, 'html'));
      }
      return found;
    };

    await report();
    await Promise.all(
      Array.from({ length: Math.max(1, sessions.length) }, async (_, w) => {
        const session = sessions[w] ?? null;
        while (next < testable.length && !steps.stopping) {
          const p = testable[next++]!;
          // The watchdog closed this browser: the next page gets a fresh one.
          if (session && !session.isOpen) await session.open().catch((e: unknown) => console.warn(`[scan] reopening a browser failed: ${(e as Error).message}`));
          active.add(p.url);
          await report();
          // One page cannot end the scan, whatever happens to its browser.
          const found = await testPage(p, session).catch((e: unknown) => {
            p.notTestedReason = `browser: ${(e as Error).message.split('\n')[0]}`;
            p.full = false;
            return [] as ScopedCandidate[];
          });
          cands.push(...found);
          p.tested = true;
          p.issues = found.length;
          // Upload screenshots now: the live view shows them, and memory is freed early.
          const idx = pages.indexOf(p);
          p.savedShots = [];
          for (const shot of p.result?.shots ?? []) {
            const key = `scans/${scanId}/pages/${idx}-${shot.viewport}.jpg`;
            if (await saveShot(key, shot.body)) p.savedShots.push({ viewport: shot.viewport, key });
          }
          if (p.result) p.result.shots = [];
          const picture = p.savedShots.find((x) => x.viewport === 'desktop') ?? p.savedShots[0];
          if (picture) showPicture(p.url, picture.key);
          active.delete(p.url);
          done++;
          const depth = p.full ? 'full' : lightBrowser && session && !p.result?.error ? 'light' : 'html';
          recent.unshift({ url: p.url, depth, issues: found.length, ...(p.result?.error ? { error: p.result.error } : {}) });
          recent.length = Math.min(recent.length, 8);
          await report();
        }
      }),
    );
    await Promise.all(sessions.map((s) => s.close().catch((e: unknown) => console.warn(`[scan] closing a browser failed: ${(e as Error).message}`))));
    sessions.length = 0;
    if (steps.stopping) for (const p of testable) if (!p.tested) p.notTestedReason ??= 'the scan was stopped before this page';
    const browserRan = pages.some((p) => p.full && p.result && !p.result.error);

    // ---- 4b. other engines: the key pages again in Safari's engine (as an iPhone) and Firefox --
    // Chromium did every check; here each key page is loaded once more to catch what breaks only
    // in that engine: script errors, failed requests, a page that does not load, layout overflow.
    const enginesUsed: string[] = [];
    const engineNotes: string[] = [];
    const keyPages = pages.filter((p) => p.full && p.result && !p.result.error);
    for (const engine of engines) {
      if (!keyPages.length) break;
      if (!steps.begin(engine === 'webkit' ? 'safari' : 'firefox')) continue;
      const name = ENGINE_NAME[engine];
      const s = new BrowserSession(engine);
      try {
        await s.open();
      } catch (e) {
        // Playwright's first line is often only "browserType.launch:" — the reason, if any, is after it.
        const why = (e as Error).message.split('\n')[0]!.replace(/^browserType\.launch:\s*/, '').trim();
        console.warn(`[scan] ${name} did not start: ${(e as Error).message.split('\n').slice(0, 3).join(' | ')}`);
        engineNotes.push(`${name}: the browser could not start on this server${why ? ` (${why})` : ''} — the key pages were not checked in it.`);
        steps.skip('unavailable');
        continue;
      }
      // Started is not working: one that cannot open a page would fail each page, and hang on a saved login.
      const cannot = await s.pageProblem();
      if (cannot) {
        console.warn(`[scan] ${name} cannot open pages: ${cannot}`);
        engineNotes.push(`${name}: this server cannot open pages in it (${cannot}) — the key pages were not checked in it.`);
        steps.skip('unavailable');
        await s.close().catch((e: unknown) => console.warn(`[scan] closing ${name} failed: ${(e as Error).message}`));
        continue;
      }
      enginesUsed.push(s.version()!);
      const view = engine === 'webkit' ? VIEWPORTS[0]! : VIEWPORTS[2]!;
      const screen = SCREENS.find((x) => x.width === view.width && x.height === view.height)!;
      let nextKey = 0;
      let doneKey = 0;
      try {
        await Promise.all(
          Array.from({ length: Math.min(3, keyPages.length) }, async () => {
            while (nextKey < keyPages.length && !steps.stopping) {
              const p = keyPages[nextKey++]!;
              await progress({ stage: 'browser', percent: 86, message: `Checking the key pages in ${name} — ${doneKey} of ${keyPages.length} done` });
              const r = await browse(s, p, { locale: p.locale, allowPrivate: allowPrivate || isFile, light: true, screens: [screen], shotSizes: [view], viewport: view, mobile: engine === 'webkit' });
              doneKey++;
              // Its browser was closed or could not make a session: that says nothing about the page.
              if (r.error && (r.browserProblem || !s.isOpen)) {
                engineNotes.push(`${name}: ${p.url} was not checked: ${r.error}`);
                continue;
              }
              if (r.error) {
                // Loaded in Chromium, failed here twice (the load is retried once).
                cands.push(
                  scope(
                    {
                      detector: 'engines',
                      ruleId: 'browser-page-fails',
                      category: 'functional',
                      severity: 'S2',
                      oracle: 'product',
                      deterministic: false,
                      reproductions: 2,
                      title: `Page does not load in ${name}`,
                      locator: 'page',
                      detail: `It loads in Chrome, but in ${name} it failed twice: ${r.error}`,
                    },
                    p,
                    engine,
                    view.name,
                  ),
                );
                continue;
              }
              for (const c of r.candidates) cands.push(scope(c, p, engine, viewportOf(c)));
              // What Chrome showed at this size that this engine does not.
              const chrome = p.result?.screens.find((x) => x.name === screen.name)?.controls;
              const missing = missingIn(chrome, r.screens[0]?.controls);
              if (missing.length) cands.push(scope(engineGapFinding(name, view.name, chrome!, missing), p, engine, view.name));
              const idx = pages.indexOf(p);
              for (const shot of r.shots) {
                const label = `${engine}-${shot.viewport}`;
                const key = `scans/${scanId}/pages/${idx}-${label}.jpg`;
                if (await saveShot(key, shot.body)) {
                  (p.savedShots ??= []).push({ viewport: label, key });
                  showPicture(p.url, key);
                }
                // Next to Chrome's picture at the same size: what this engine lays out another way.
                const chromeKey = p.savedShots?.find((x) => x.viewport === shot.viewport)?.key;
                const chromeShot = chromeKey ? await storage.get(chromeKey).catch(() => null) : null;
                const look = chromeShot ? compareLayouts(chromeShot.body, shot.body) : null;
                if (!look) continue;
                const diffKey = `scans/${scanId}/pages/${idx}-${label}-vs-chrome.jpg`;
                const keep = look.differentPercent >= 1 && (await saveShot(diffKey, look.diff));
                (p.engineLooks ??= []).push({ engine, viewport: shot.viewport, differentPercent: look.differentPercent, ...(keep ? { diffKey } : {}) });
                // Reported for Firefox only: it runs as a desktop browser, as Chrome's picture was
                // taken. Safari's engine runs as an iPhone (touch, mobile rendering) against a
                // narrowed desktop Chrome — too different a setting to judge; it is shown, not reported.
                if (engine === 'firefox' && look.differentPercent >= ENGINE_LOOKS_DIFFERENT) {
                  cands.push(
                    scope(
                      {
                        detector: 'engines',
                        ruleId: 'engine-looks-different',
                        category: 'visual',
                        severity: 'S3',
                        oracle: 'product',
                        deterministic: false,
                        // Pictures differ for good reasons too (a slider at another slide, a banner that came later).
                        needsReview: true,
                        title: `The page looks different in ${name} than in Chrome`,
                        locator: 'page',
                        viewport: shot.viewport,
                        detail: `At the same screen size, ${look.differentPercent}% of what is on the page in ${name} has nothing like it in Chrome's picture (allowing for text drawn differently and lines that wrap elsewhere): a section missing, unstyled or laid out another way. The picture marks it.`,
                        shot: look.diff,
                      },
                      p,
                      engine,
                      shot.viewport,
                    ),
                  );
                }
              }
            }
          }),
        );
      } catch (e) {
        engineNotes.push(`${name}: the key pages could not be checked: ${(e as Error).message.split('\n')[0]}`);
      }
      await s.close().catch((e: unknown) => console.warn(`[scan] closing ${name} failed: ${(e as Error).message}`));
    }

    // ---- 4b2. visitor settings: dark mode, reduce motion, a phone on 4G, a visitor in Saudi Arabia (conditions.ts) ----
    const conditionNotes: string[] = [];
    let conditions: { pages: number; darkMode: boolean; slowLcp: number | null; saudi?: { lang: string; sameAsEnglish: boolean } } | null = null;
    const conditionPages = pages.filter((p) => p.full && p.tested && !p.result?.error).slice(0, 3);
    if (useBrowser && so.conditions !== false && conditionPages.length && steps.begin('settings')) {
      const cs = new BrowserSession();
      try {
        await cs.open();
        await progress({ stage: 'browser', percent: 86, message: 'Checking dark mode, reduced motion, a phone on 4G and a visitor in Saudi Arabia…' }, true);
        conditions = { pages: 0, darkMode: false, slowLcp: null };
        for (const p of conditionPages) {
          const state = p.role ? roles.get(p.role)?.state : undefined;
          const r = await checkConditions(cs, p.url, { allowPrivate: allowPrivate || isFile, ...siteOpt, ...(state ? { storageState: state } : {}) });
          conditions.pages++;
          conditions.darkMode ||= r.darkMode;
          if (r.slowLcp !== null && p === conditionPages[0]) conditions.slowLcp = r.slowLcp;
          if (r.saudi && p === conditionPages[0]) conditions.saudi = r.saudi;
          for (const c of r.candidates) cands.push(scope(c, p, 'chromium', c.viewport ?? 'desktop'));
          for (const e of r.checkErrors) conditionNotes.push(`${p.url} — ${e}`);
          if (r.stalled) await cs.restart();
        }
      } catch (e) {
        conditionNotes.push(`Dark mode, reduced motion, slow-network and Saudi-visitor checks could not run: ${(e as Error).message.split('\n')[0]}`);
      } finally {
        await cs.close().catch((e: unknown) => console.warn(`[scan] closing the conditions browser failed: ${(e as Error).message}`));
      }
    }

    // ---- 4b2a. embedded YouTube and Vimeo videos that no longer play (media-embeds.ts) ----------
    let embedsSeen: { videos: number; checked: number } | null = null;
    const embeds = isFile ? [] : pages.filter((p) => p.tested).flatMap((p) => embedsIn(p.result?.html || p.html || '', p.url));
    if (embeds.length) {
      const r = await checkEmbeds(embeds, opts.videoFetch ?? fetch);
      embedsSeen = { videos: new Set(embeds.map((e) => `${e.provider}:${e.id}`)).size, checked: r.checked };
      for (const f of r.findings) {
        for (const url of f.pages) {
          const p = pages.find((x) => x.url === url);
          if (p) cands.push(scope(f.candidate, p, 'http'));
        }
      }
    }

    // ---- 4b2b. times for a visitor in another time zone (time-zone.ts) -----------------------
    // Pages that carry timestamps — in their HTML, or fields named like times in their API
    // answers — opened again by a visitor in Riyadh (and Dubai to confirm): a time shown as the
    // UTC clock time instead of the one the page's own data states. Reads only.
    let timeZone: { pages: number; stamps: number; checked: number; visitor: string } | null = null;
    const TIME_FIELD = /(?:^|_)(?:at|date|time|datetime|starts?|ends?|scheduled|slot)$|At$|Date$|Time$/;
    const hasStamp = (p: PageWork) => STAMP.test(p.result?.html ?? '');
    const hasTimeField = (p: PageWork) => (p.result?.api ?? []).some((c) => Object.keys(c.shape ?? {}).some((k) => TIME_FIELD.test(k.split(/[.[\]]+/).filter(Boolean).pop() ?? '')));
    const timePages = [...pages.filter((p) => p.tested && !p.result?.error && hasStamp(p)), ...pages.filter((p) => p.tested && !p.result?.error && !hasStamp(p) && hasTimeField(p))].slice(0, 4);
    if (useBrowser && timePages.length && steps.begin('times')) {
      const ts = new BrowserSession();
      try {
        await ts.open();
        await progress({ stage: 'browser', percent: 86, message: `Checking the times shown, for a visitor in ${TZ_VISITORS[0]}…` }, true);
        timeZone = { pages: 0, stamps: 0, checked: 0, visitor: TZ_VISITORS[0] };
        for (const p of timePages) {
          const state = p.role ? roles.get(p.role)?.state : undefined;
          try {
            const r = await bounded(OUTSIDE_CHECK_MS, 'the time-zone check', () => checkTimeZone(ts, p.url, { allowPrivate: allowPrivate || isFile, ...siteOpt, ...(state ? { storageState: state } : {}) }));
            timeZone.pages++;
            timeZone.stamps += r.stamps;
            timeZone.checked += r.checked;
            for (const c of r.candidates) cands.push(scope(c, p, 'chromium'));
          } catch (e) {
            conditionNotes.push(`${p.url} — times for a visitor in another time zone: ${(e as Error).message.split('\n')[0]}`);
            if (e instanceof TookTooLong) await ts.restart();
          }
        }
      } catch (e) {
        conditionNotes.push(`The times shown could not be checked for a visitor in another time zone: ${(e as Error).message.split('\n')[0]}`);
      } finally {
        await ts.close().catch((e: unknown) => console.warn(`[scan] closing the time-zone browser failed: ${(e as Error).message}`));
      }
    }

    // ---- 4b3. consent and trackers on the home page, as a first-time visitor (privacy.ts) ----
    let privacy: { trackers: string[]; cookies: string[]; banner: string | null; privacyLink: boolean } | null = null;
    const firstPage = pages.find((p) => !p.role && p.tested && !p.result?.error);
    if (useBrowser && firstPage && steps.begin('privacy')) {
      const ps = new BrowserSession();
      try {
        await ps.open();
        const r = await bounded(OUTSIDE_CHECK_MS, 'the cookie-consent check', () => checkPrivacy(ps, firstPage.url, { allowPrivate: allowPrivate || isFile, ...siteOpt }));
        privacy = { trackers: r.trackers, cookies: r.cookies, banner: r.banner, privacyLink: r.privacyLink };
        for (const c of r.candidates) cands.push(scope(c, firstPage, 'chromium'));
      } catch (e) {
        conditionNotes.push(`Cookie consent and trackers could not be checked: ${(e as Error).message.split('\n')[0]}`);
      } finally {
        await ps.close().catch((e: unknown) => console.warn(`[scan] closing the privacy browser failed: ${(e as Error).message}`));
      }
    }

    // ---- 4b4. when a third party is down: home + one key page (resilience.ts) ---------------
    let resilience: { pages: number; hosts: { host: string; held: boolean }[] } | null = null;
    const resiliencePages = pages.filter((p) => !p.role && p.full && p.tested && !p.result?.error).slice(0, 2);
    if (useBrowser && resiliencePages.length && steps.begin('outage')) {
      const rs = new BrowserSession();
      try {
        await rs.open();
        await progress({ stage: 'browser', percent: 86, message: 'Checking what happens when a third-party service is down…' }, true);
        resilience = { pages: 0, hosts: [] };
        for (const p of resiliencePages) {
          const r = await bounded(OUTSIDE_CHECK_MS, 'the third-party outage check', () => checkResilience(rs, p.url, { allowPrivate: allowPrivate || isFile, ...siteOpt }));
          resilience.pages++;
          for (const h of r.hosts) if (!resilience.hosts.some((x) => x.host === h.host)) resilience.hosts.push(h);
          for (const c of r.candidates) cands.push(scope(c, p, 'chromium'));
        }
      } catch (e) {
        conditionNotes.push(`Third-party outage checks could not run: ${(e as Error).message.split('\n')[0]}`);
      } finally {
        await rs.close().catch((e: unknown) => console.warn(`[scan] closing the resilience browser failed: ${(e as Error).message}`));
      }
    }

    // ---- 4b5. phones, by touch: the menu and sliders on the key pages (phone.ts) ---------------
    // Two visitor pages and the first page of each test login (an app's side bar folds into a
    // menu button on phones). Pressing menu buttons and swiping is acting on the page: verified
    // sites only, as for clicking controls. Forms on a phone are checked with the forms (4c),
    // recorded flows with the flows (4c2), and logins last (4e2).
    let phone: {
      pages: number;
      menu: string[];
      sliders: { tested: number; autoplay: number };
      forms?: { checked: number; problems: number; notFound: number };
      flows?: { replayed: number; failed: number };
      logins?: { role: string; ok: boolean }[];
    } | null = null;
    const phonePages = [
      ...pages.filter((p) => !p.role && p.full && p.tested && !p.result?.error).slice(0, 2),
      ...[...roles.keys()].slice(0, 2).flatMap((role) => pages.filter((p) => p.role === role && p.full && p.tested && !p.result?.error).slice(0, 1)),
    ];
    if (useBrowser && phonePages.length && !verified) conditionNotes.push('The phone menu and sliders were not tried — tapping and swiping need a verified site, as clicking controls does.');
    if (useBrowser && phonePages.length && verified && steps.begin('touch')) {
      const ph = new BrowserSession();
      try {
        await ph.open();
        await progress({ stage: 'browser', percent: 86, message: 'Trying the menu and sliders on a phone, by touch…' }, true);
        phone = { pages: 0, menu: [], sliders: { tested: 0, autoplay: 0 } };
        for (const p of phonePages) {
          const state = p.role ? roles.get(p.role)?.state : undefined;
          const r = await checkPhone(ph, p.url, { allowPrivate: allowPrivate || isFile, ...siteOpt, envType: writeEnv, ...(state ? { storageState: state } : {}) });
          phone.pages++;
          if (r.menu) phone.menu.push(r.menu);
          phone.sliders.tested += r.sliders.tested;
          phone.sliders.autoplay += r.sliders.autoplay;
          for (const c of r.candidates) cands.push(scope(c, p, 'chromium', c.viewport ?? 'mobile'));
          for (const e of r.checkErrors) conditionNotes.push(`${p.url} — ${e}`);
          if (r.stalled) await ph.restart();
        }
        if (phone.sliders.autoplay) conditionNotes.push(`${phone.sliders.autoplay} slider(s) move by themselves, so swiping them on a phone was not judged.`);
      } catch (e) {
        conditionNotes.push(`The phone menu and sliders could not be checked: ${(e as Error).message.split('\n')[0]}`);
      } finally {
        await ph.close().catch((e: unknown) => console.warn(`[scan] closing the phone browser failed: ${(e as Error).message}`));
      }
    }

    // ---- 4b9. the first questions (questions.ts): answered by now, or within their wait, they are used from here on. The
    // place the scan is in, named, lets the journeys and the forms send their test data there --------------------------
    if (asking && steps.begin('ask')) {
      questions = await waitForAnswers(db, scanId, {
        until: asking.at + (opts.answerWaitMs ?? ANSWER_WAIT_MS),
        going: () => !steps.stopping,
        tick: (left, open) =>
          progress({ stage: 'browser', percent: 86, message: `Waiting for your ${open === 1 ? 'answer' : `${open} answers`} on this page before the journeys and forms; Proov goes on without ${open === 1 ? 'it' : 'them'} in ${Math.max(1, Math.ceil(left / 60_000))} min…` }, true),
      });
      placeNamed = await readPlace(questions, placeNotes);
      // Forms and journeys are not sent login by login: another login still where nobody said keeps the whole scan held.
      const named = placeNamed;
      const stillHeld = named ? heldAll.find((h) => h.role !== named.role || h.why === 'strayed') : undefined;
      if (named && stillHeld) placeNotes.push(`You named "${named.name}" for "${named.role}", and the next scans go there. This scan still sent no test data, as ${heldReason(stillHeld)}.`);
      else if (named && !named.here && (await moveInto(named, placeNotes))) {
        heldWrites = null;
        writeEnv = writeEnvironment(envType, { verified, held: false });
        placeNamed = { ...named, here: true };
      } else if (named?.here) {
        heldWrites = null;
        writeEnv = writeEnvironment(envType, { verified, held: false });
        placeNotes.push(`You named "${named.name}", the organization the scan was in as "${named.role}": any test data its journeys and forms send goes there.`);
      }
    }
    // The answers the first round of journeys is given: those about the app as a whole, heard by now.
    const heard = new Set(questions.filter((q) => q.answer).map((q) => q.id));
    const firstAnswers = answersFor(null, questions);
    const sendForms = so.submitForms === true && verified && !wroteBefore && !heldWrites;
    // Sending was asked for, and the only reason nothing goes is the place the account is in.
    const heldBecause = so.submitForms === true && verified && !wroteBefore && heldWrites ? { en: `${heldReason(heldWrites)}, and it sends test data only to a place you name`, ar: `${heldReasonAr(heldWrites)}، وهو لا يرسل بيانات اختبار إلا إلى مكان تسمّيه` } : null;

    // ---- 4c0. what the app is for (understand.ts): its owner's words, or what Proov made of what it showed -----------
    // Read from a scan that saw the app: not one page, a change alone or no browser, and not another site it moved to.
    const readsApp = !isFile && !apiOnly && !movedAway;
    let appBrief = readsApp ? await storedBrief(db, scan.projectId) : null;
    const seenOfApp = {
      home: home.result?.shows ?? home.title ?? '',
      pages: pages.filter((p) => p.tested).map((p) => ({ path: `${new URL(p.url).pathname}${new URL(p.url).hash}`, title: p.title ?? null })),
      inside: logins.flatMap((l) => (l.app ? [l.app] : [])),
    };
    const sameAsRead = appBrief?.by === 'proov' && appBrief.basis === briefBasis(seenOfApp);
    if (gateway && readsApp && useBrowser && !so.onlyPage && !so.change && appBrief?.by !== 'owner' && !sameAsRead && steps.begin('understand')) {
      await progress({ stage: 'browser', percent: 89, message: 'Working out what the app is for…' }, true);
      const fresh = await understandApp(gateway, seenOfApp);
      // An owner who saved their own words while this ran keeps them, and the scan follows them.
      if (fresh) appBrief = (await keepBrief(db, scan.projectId, fresh)) ? fresh : await storedBrief(db, scan.projectId);
    }

    // ---- 4c3. the change's checks, then 4c4. the main journeys (checks-run.ts). Before the forms:
    // sending test data through an edit form changes what these checks read ------------------
    // Both are worked out step by step on live pages and replayed fresh for the verdict; writes as
    // for forms and flows: with the owner's permission, or on a test site.
    const checkWrites = sendForms || writeEnv === 'test';
    // After Scout, no test takes the account to another workspace: every later write would follow it there.
    const stay = scoutRan ? staysRefusal(elsewhere) : () => null;
    const walk = async (gw: ModelGateway, all: ChangeCheck[], o: { shots: ScanShotFolder; refuse?: (p: Pressed) => string | null; about?: string; writes?: boolean; shotName?: (i: number) => string; message: (i: number, c: ChangeCheck) => string }) => {
      // A login moved into the place the owner named starts nothing on a page it did not find again there.
      const kept = all.flatMap((c, i) => (outOfPlace(c.role, c.startUrl) ? [] : [i]));
      const checks = kept.map((i) => all[i]!);
      const runs = checks.length ? await walkKept(gw, checks, { ...o, shotName: (k) => o.shotName?.(kept[k]!) ?? String(kept[k]), message: (k, c) => o.message(kept[k]!, c) }) : [];
      return all.map((c, i): CheckRun => runs[kept.indexOf(i)] ?? { result: { ...c, outcome: 'not-verified', steps: [], reason: `It starts on ${c.startUrl}, which Proov did not find inside the organization you named, so it was not walked there.` } });
    };
    const walkKept = async (gw: ModelGateway, checks: ChangeCheck[], o: { shots: ScanShotFolder; refuse?: (p: Pressed) => string | null; about?: string; writes?: boolean; shotName: (i: number) => string; message: (i: number, c: ChangeCheck) => string }) => {
      const cb = new BrowserSession();
      try {
        await cb.open();
        return await runChecks({
          gateway: gw,
          checks,
          allowWrites: o.writes ?? checkWrites,
          origin: new URL(startUrl).origin,
          ...(o.refuse ? { refuse: o.refuse } : {}),
          ...(o.about ? { about: o.about } : {}),
          newContext: async (role) => {
            const state = role ? roles.get(role)?.state : undefined;
            if (role && !state) return null;
            return cb.newContext({ allowPrivate, ...siteOpt, ...(state ? { storageState: state } : {}) });
          },
          saveShot: async (i, shot) => {
            const key = `scans/${scanId}/${o.shots}/${o.shotName(i)}.jpg`;
            if (!(await saveShot(key, shot))) return null;
            showPicture(checks[i]?.startUrl ?? startUrl, key);
            return key;
          },
          onCheck: (i, c) => progress({ stage: 'browser', percent: 90, message: o.message(i, c) }, true),
        });
      } finally {
        await cb.close().catch((e: unknown) => console.warn(`[scan] closing the ${o.shots} browser failed: ${(e as Error).message}`));
      }
    };
    const pageOf = (c: ChangeCheck) => pages.find((x) => x.url === c.startUrl && (x.role ?? undefined) === c.role) ?? pages.find((x) => x.url === c.startUrl) ?? home;

    const changeResults: ChangeCheckResult[] = [];
    if (change && gateway && change.plan.checks.length && steps.begin('checks')) {
      const n = change.plan.checks.length;
      if (!useBrowser) change.notes.push(`The ${n} change check(s) need the browser pass, so they did not run.`);
      else if (!verified) change.notes.push(`The ${n} change check(s) were not run: Proov clicks through a site only after its owner is verified (Sites → Verify).`);
      else {
        try {
          const runs = await walk(gateway, change.plan.checks, { shots: 'change', refuse: stay, about: changeBrief(change.ctx), message: (i) => `Testing the change: check ${i + 1} of ${n}…` });
          for (const [i, run] of runs.entries()) {
            changeResults.push(run.result);
            if (!run.failure) continue;
            cands.push(
              scope(
                {
                  detector: 'change',
                  ruleId: 'change-check-failed',
                  category: 'functional',
                  severity: 'S2',
                  oracle: 'purpose',
                  deterministic: false,
                  reproductions: 2,
                  title: `The change does not work: ${run.result.name}`,
                  locator: `change:${i}`,
                  detail: `${run.failure.message}\nSteps: ${run.result.steps.join(' · ')}`,
                  ...(run.failure.shot ? { shot: run.failure.shot } : {}),
                },
                pageOf(run.result),
                'chromium',
              ),
            );
          }
        } catch (e) {
          change.notes.push(`The change checks could not run: ${(e as Error).message.split('\n')[0]}`);
        }
      }
    }

    // The money tour and a logged-in app's main area, on top of every page already tested.
    let journeys: { results: ChangeCheckResult[]; notes: string[] } | null = null;
    // What the first round was planned from and what it planned, for a second round with the owner's answers.
    let journeyInput: Omit<Parameters<typeof planJourneys>[2], 'max' | 'writes'> | null = null;
    let journeyPlan: ChangeCheck[] = [];
    const journeyFinding = (run: { result: ChangeCheckResult; failure?: { message: string; shot?: Uint8Array } }, i: number) => {
      if (!run.failure) return;
      cands.push(
        scope(
          {
            detector: 'journeys',
            ruleId: 'journey-failed',
            category: 'functional',
            severity: 'S2',
            oracle: 'purpose',
            deterministic: false,
            reproductions: 2,
            title: `A main journey does not work: ${run.result.name}`,
            locator: `journey:${i}`,
            detail: `${run.failure.message}\nSteps: ${run.result.steps.join(' · ')}`,
            ...(run.failure.shot ? { shot: run.failure.shot } : {}),
          },
          pageOf(run.result),
          'chromium',
        ),
      );
    };
    const journeyRefuse = (p: Pressed) => journeyRefusal(p) ?? stay(p);
    if (gateway && useBrowser && !isFile && journeysAsked && steps.begin('journeys')) {
      journeys = { results: [], notes: [...placeNotes] };
      if (!verified) journeys.notes.push('The main journeys were not walked: Proov clicks through a site only after its owner is verified (Sites → Verify).');
      else {
        try {
          const origin = new URL(startUrl).origin;
          const accounts = logins.filter((l) => l.ok && l.landingUrl && sameSite(l.landingUrl, origin)).map((l) => ({ name: l.role, startUrl: l.landingUrl! }));
          // Planned from everything tested, inside the app too, and what its menus and dialogs opened: each account's own tasks.
          const seen = pages.filter((p) => p.tested && p.status === 200 && !outOfPlace(p.role, p.url)).map((p) => ({ url: p.url, ...(p.title ? { title: p.title } : {}), ...(p.role ? { role: p.role } : {}) }));
          const opens = appStates.filter((st) => !outOfPlace(st.role, st.url)).map((st) => ({ role: st.role, url: st.url, path: st.steps.map(describeStep) }));
          journeyInput = { origin, pages: seen, roles: accounts, opens, ...(appBrief ? { brief: appBrief } : {}) };
          await progress({ stage: 'browser', percent: 90, message: 'Planning the main journeys…' }, true);
          const plan = await planJourneys(gateway, profile, { ...journeyInput, max: journeyBudget(maxPages), writes: checkWrites, ...(firstAnswers.length ? { owner: firstAnswers } : {}) });
          if (plan.note) journeys.notes.push(plan.note);
          journeyPlan = plan.journeys;
          const n = plan.journeys.length;
          const told = plan.journeys.map((j) => (firstAnswers.length ? { ...j, owner: firstAnswers } : j));
          const runs = n ? await walk(gateway, told, { shots: 'journeys', refuse: journeyRefuse, message: (i, c) => `Walking journey ${i + 1} of ${n}: ${c.name}…` }) : [];
          for (const [i, run] of runs.entries()) {
            journeys.results.push(run.result);
            journeyFinding(run, i);
          }
          if (!checkWrites && runs.some((r) => r.result.outcome === 'not-verified' && /sending was off/.test(r.result.reason ?? ''))) {
            journeys.notes.push('Some journeys stopped where the site saves something (a cart, a form): tick "Submit forms with test data", or scan a test site, to walk past it.');
          }
          // The person who started the scan is asked what only they know; the scan goes on while they answer.
          if (so.ask) {
            const more = await writeQuestions(gateway, journeys.results, blockedJourneys(journeys.results), appBrief, await currentQuestions(db, scanId));
            if (more.length) {
              questions = await askQuestions(db, scanId, more);
              asking = { at: Date.now() };
              await progress({ stage: 'browser', percent: 90, message: `Proov has ${more.length === 1 ? 'a question' : `${more.length} questions`} for you on this page; it keeps testing while you answer.` }, true);
            }
          }
        } catch (e) {
          journeys.notes.push(`The main journeys could not be walked: ${(e as Error).message.split('\n')[0]}`);
        }
      }
    }

    // ---- 4c. forms: every distinct form, case by case (see forms.ts) ----------------------
    let formReports: FormReport[] = [];
    const formNotes: string[] = [];
    if (wroteBefore && (so.submitForms || so.writeTogether || so.rateLimits)) {
      formNotes.push('This scan was started again after the scanner stopped, and its first run had already begun sending forms — this time forms were checked without sending, so nothing reached the site twice.');
    }
    if (so.submitForms && !verified) formNotes.push('Submitting forms was asked for, but it is only done on sites whose owner is verified — forms were checked without sending.');
    // Several users writing at once: real parallel writes, so only on a staging / test scan.
    const together = so.writeTogether === true && sendForms && envType === 'test' ? WRITE_TOGETHER_SESSIONS : 0;
    if (so.writeTogether && !together)
      formNotes.push(
        `Several users writing at once was asked for, but it runs only ${!verified ? 'on sites whose owner is verified' : !sendForms ? 'with "Submit forms with test data"' : 'on scans set to Staging / test — on a live site each form gets one real entry per scan'}.`,
      );
    if (so.rateLimits && verified && !wroteBefore && heldWrites) formNotes.push(`The rate-limit check was asked for, but it sends many requests, and this scan sends no test data: ${heldReason(heldWrites)}.`);
    const rateLimits = so.rateLimits === true && verified && !wroteBefore && !heldWrites;
    if (so.rateLimits && !verified) formNotes.push('The rate-limit check was asked for, but it runs only on sites whose owner is verified.');
    // Pages with fields: the key pages first, then every other page that has an input on it.
    const withFields = pages.filter((p) => p.tested && !p.result?.error && /<(form|input|textarea|select)\b/i.test(p.result?.html || p.html || ''));
    const notFoundAgain = withFields.filter((p) => outOfPlace(p.role, p.url));
    if (notFoundAgain.length) formNotes.push(`The forms on ${notFoundAgain.length} page(s) Proov found before it went into the organization you named, and did not find again inside it (such as ${notFoundAgain[0]!.url}), were not tested, as they may belong to the first one.`);
    const formPages = withFields
      .filter((p) => !outOfPlace(p.role, p.url))
      .sort((a, b) => Number(b.full) - Number(a.full))
      .slice(0, 25);
    if (useBrowser && so.forms !== false && formPages.length && steps.begin('forms')) {
      const fs = new BrowserSession();
      try {
        await fs.open();
        await progress({ stage: 'browser', percent: 87, message: 'Finding and testing forms…' }, true);
        if (sendForms || rateLimits) await db.update(schema.scans).set({ coverage: { writesBegan: true } }).where(eq(schema.scans.id, scanId));
        const r = await testForms(
          formPages.map((p) => ({ url: p.url, ...(p.role ? { role: p.role } : {}) })),
          {
            submit: sendForms,
            ...(heldBecause ? { heldBecause } : {}),
            together,
            rateLimits,
            email: opts.inbox ? inboxAddress(scan.projectId, 'forms', opts.inbox.domain) : 'proov-test@proovqa.com',
            ...(savedPhone ? { testPhone: savedPhone } : {}),
            maxForms: Math.max(5, Math.ceil(maxFull * 1.5)),
            contextFor: (t) => {
              const state = t.role ? roles.get(t.role)?.state : undefined;
              return fs.newContext({ allowPrivate: allowPrivate || isFile, ...siteOpt, ...(state ? { storageState: state } : {}), ...(t.phone ? { viewport: PHONE, mobile: true } : {}) });
            },
            // The site may end the session while forms are tested: log in again, as for pages.
            checkSession: async (t, finalUrl, html) => {
              const run = t.role ? roles.get(t.role) : undefined;
              const before = pages.find((p) => p.url === t.url && p.role === t.role)?.html ?? undefined;
              if (!run?.state || !run.isLoggedOut(finalUrl, html, before, t.url)) return 'live';
              return (await run.relogin(fs, run.gen)) ? 'renewed' : 'ended';
            },
            saveShot: async (name, body) => {
              const key = `scans/${scanId}/forms/${name}.jpg`;
              return (await saveShot(key, body)) ? key : null;
            },
            onProgress: (d, t) => void progress({ stage: 'browser', percent: 88, message: `Testing forms — ${d} of ${t} done` }),
          },
        );
        formReports = r.reports;
        formNotes.push(...r.notes);
        // The test records it created are kept at once: if a later step fails, they can still be
        // found and deleted (cleanup reads coverage.forms.reports).
        if (sendForms) await db.update(schema.scans).set({ coverage: { writesBegan: true, forms: { reports: formReports } } }).where(eq(schema.scans.id, scanId));
        for (const { candidate, target: t } of r.candidates) {
          const p = pages.find((x) => x.url === t.url && x.role === t.role);
          if (p) cands.push(scope(candidate, p, 'chromium'));
        }
      } catch (e) {
        formNotes.push(`Forms could not be tested: ${(e as Error).message.split('\n')[0]}`);
      } finally {
        await fs.close().catch((e: unknown) => console.warn(`[scan] closing the forms browser failed: ${(e as Error).message}`));
      }
    }
    const formsTested = formReports.filter((f) => f.tested);
    const onPhone = formReports.filter((f) => f.phone);
    if (onPhone.length) {
      phone ??= { pages: 0, menu: [], sliders: { tested: 0, autoplay: 0 } };
      phone.forms = { checked: onPhone.filter((f) => f.phone!.result !== 'not-found').length, problems: onPhone.filter((f) => f.phone!.result === 'problem').length, notFound: onPhone.filter((f) => f.phone!.result === 'not-found').length };
    }
    if (formsTested.length && !sendForms && formsTested.some((f) => f.kind !== 'search')) {
      formNotes.push(`${formsTested.length} form(s) were checked without sending: what the server accepts or rejects was not tested. ${heldBecause ? `Nothing was sent as ${heldBecause.en}.` : 'Tick "Submit forms with test data" to test it (it creates test records).'}`);
    }

    // ---- 4c2. recorded flows: each replayed in a fresh browser (packages/replay) ------------
    const flowRuns: (FlowRunSummary & { id: string; name: string; role?: string })[] = [];
    const flowNotes: string[] = [];
    const savedFlows = isFile ? [] : await listFlows(db, scan.projectId);
    if (savedFlows.length && (!useBrowser || !verified)) {
      flowNotes.push(`${savedFlows.length} recorded flow(s) were not replayed: ${!verified ? 'flows run only on sites whose owner is verified' : 'they need the browser pass'}.`);
    } else if (savedFlows.length && steps.begin('flows')) {
      // Writes as for forms: with the owner's permission, or on a verified test site.
      const allowWrites = checkWrites;
      const fl = new BrowserSession();
      try {
        await fl.open();
        await progress({ stage: 'browser', percent: 89, message: `Replaying ${savedFlows.length} recorded flow(s)…` }, true);
        for (const f of savedFlows.slice(0, 10)) {
          const state = f.role ? roles.get(f.role)?.state : undefined;
          if (f.role && !state) {
            flowNotes.push(`Flow "${f.name}" was not replayed: it starts logged in as "${f.role}", and that test login did not work in this scan.`);
            continue;
          }
          // A login moved into the place the owner named saves only on pages found there again.
          const away = outOfPlace(f.role, f.startUrl);
          if (away && allowWrites) flowNotes.push(`Flow "${f.name}" was replayed without saving: it starts on ${f.startUrl}, which Proov did not find inside the organization you named for "${f.role}".`);
          const replay = async () => {
            const ctx = await fl.newContext({ allowPrivate: allowPrivate || isFile, ...siteOpt, ...(state ? { storageState: state } : {}) });
            try {
              return await replayFlow(ctx, f, { allowWrites: allowWrites && !away, refuse: stay });
            } finally {
              await ctx.close().catch(() => {});
            }
          };
          let r = await replay();
          // A failure is replayed once more before it is reported as a bug.
          const again = r.outcome === 'failed' ? await replay() : null;
          const confirmed = again?.outcome === 'failed' && again.at === r.at;
          if (again && again.outcome !== 'failed') r = { ...r, message: `${r.message ?? ''} (It worked on a second try.)` };
          const summary = await recordFlowRun(db, f.id, again && confirmed ? again : r);
          flowRuns.push({ id: f.id, name: f.name, ...(f.role ? { role: f.role } : {}), ...summary });
          // A flow that runs to the end on a computer, once more on a phone — never writing (a
          // stopped save ends the replay as "stopped", not failed). Recorded on a computer, a
          // phone may reach a step another way (through the menu): for a person to review.
          if (r.outcome === 'passed') {
            const onPhone = async () => {
              const ctx = await fl.newContext({ allowPrivate: allowPrivate || isFile, ...siteOpt, ...(state ? { storageState: state } : {}), viewport: PHONE, mobile: true });
              try {
                return await replayFlow(ctx, f, { allowWrites: false, refuse: stay });
              } finally {
                await ctx.close().catch(() => {});
              }
            };
            let ph = await onPhone();
            let phoneConfirmed = false;
            if (ph.outcome === 'failed') {
              const twice = await onPhone();
              phoneConfirmed = twice.outcome === 'failed' && twice.at === ph.at;
              if (phoneConfirmed) ph = twice;
            }
            phone ??= { pages: 0, menu: [], sliders: { tested: 0, autoplay: 0 } };
            phone.flows ??= { replayed: 0, failed: 0 };
            phone.flows.replayed++;
            const pp = pages.find((x) => x.url === f.startUrl && x.role === f.role) ?? pages.find((x) => x.tested && x.role === f.role) ?? pages.find((x) => x.tested);
            if (ph.outcome === 'failed' && pp) {
              phone.flows.failed++;
              const at = ph.at !== undefined && ph.at >= 0 ? ph.at : -1;
              cands.push(
                scope(
                  {
                    detector: 'flows',
                    ruleId: 'mobile-flow-fails',
                    category: 'responsive',
                    severity: 'S3',
                    oracle: 'purpose',
                    deterministic: false,
                    reproductions: phoneConfirmed ? 2 : 1,
                    needsReview: true,
                    viewport: 'mobile',
                    setup: 'Use a phone (390 × 844, touch)',
                    title: `Recorded flow "${f.name}" stops on a phone at step ${at + 1}: ${at >= 0 && f.steps[at] ? describeStep(f.steps[at]!) : 'Open the start page'}`,
                    locator: `flow:${f.id}:phone`,
                    detail: `It runs to the end on a computer. On a 390px phone: ${ph.message ?? 'the step did not work'}`,
                    ...(ph.shot ? { shot: ph.shot } : {}),
                  },
                  pp,
                  'chromium',
                  'mobile',
                ),
              );
            }
          }
          if (r.outcome !== 'failed') continue;
          const at = r.at !== undefined && r.at >= 0 ? r.at : -1;
          const stepText = at >= 0 && f.steps[at] ? describeStep(f.steps[at]!) : 'Open the start page';
          const p = pages.find((x) => x.url === f.startUrl && x.role === f.role) ?? pages.find((x) => x.tested && x.role === f.role) ?? pages.find((x) => x.tested);
          if (!p) continue;
          const shot = (again && confirmed ? again : r).shot;
          cands.push(
            scope(
              {
                detector: 'flows',
                ruleId: 'flow-failed',
                category: 'functional',
                severity: 'S2',
                oracle: 'purpose',
                deterministic: false,
                reproductions: confirmed ? 2 : 1,
                ...(confirmed ? {} : { needsReview: true }),
                title: `Recorded flow "${f.name}" fails at step ${at + 1}: ${stepText}`,
                locator: `flow:${f.id}`,
                detail: `${r.message ?? ''}\nSteps: ${f.steps.map((s, i) => `${i + 1}. ${describeStep(s)}`).join(' · ')}`,
                ...(shot ? { shot } : {}),
              },
              p,
              'chromium',
            ),
          );
        }
      } catch (e) {
        flowNotes.push(`Recorded flows could not be replayed: ${(e as Error).message.split('\n')[0]}`);
      } finally {
        await fl.close().catch((e: unknown) => console.warn(`[scan] closing the flows browser failed: ${(e as Error).message}`));
      }
    }
    for (const run of flowRuns) if (run.outcome === 'stopped') flowNotes.push(`Flow "${run.name}" stopped at step ${(run.at ?? 0) + 1}: ${run.message ?? ''}`);

    // ---- 4c5. one item's amount across pages (value-consistency.ts) ----------------------
    // Read from what the page pass rendered; a difference is looked at once more before it is reported.
    const valueNotes: string[] = [];
    const seenAmounts = (html: string, url: string) => {
      const found = amountsOf(html, url);
      return { ...found, items: found.items.map((i) => ({ ...i, href: normalizeUrl(i.href) ?? i.href })) };
    };
    // A moved account's pages were read in the first place and would be looked at again in the named one: its amounts are not
    // compared, as two places' figures differ for no fault.
    const differences = valueDifferences(pages.flatMap((p) => (p.result?.html && p.status === 200 && !(p.role && movedRoles.has(p.role)) ? [{ url: p.url, ...(p.role ? { role: p.role } : {}), amounts: seenAmounts(p.result.html, p.url) }] : [])));
    if (differences.length && useBrowser && steps.begin('amounts')) {
      await progress({ stage: 'browser', percent: 90, message: 'Looking again at amounts that differ between pages…' }, true);
      const vb = new BrowserSession();
      try {
        await vb.open();
        for (const d of differences) {
          const state = d.role ? roles.get(d.role)?.state : undefined;
          if (d.role && !state) continue;
          const ctx = await vb.newContext({ allowPrivate, ...siteOpt, ...(state ? { storageState: state } : {}) });
          try {
            const again = [];
            for (const url of [d.on, d.elsewhere]) {
              const page = await ctx.newPage();
              await page.goto(url, { waitUntil: 'load', timeout: 20_000 });
              await page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => {});
              again.push({ url, ...(d.role ? { role: d.role } : {}), amounts: seenAmounts(await page.content(), url) });
              await page.close();
            }
            if (!valueDifferences(again).some((x) => x.href === d.href)) continue;
            const pathOf = (u: string) => new URL(u).pathname;
            const label = d.label || pathOf(d.href);
            cands.push(
              scope(
                {
                  detector: 'values',
                  ruleId: 'value-differs-across-pages',
                  category: 'functional',
                  severity: 'S2',
                  oracle: 'product',
                  deterministic: false,
                  reproductions: 2,
                  ...(gateway ? {} : { needsReview: true }),
                  title: `The same item shows a different amount on two pages${d.label ? `: ${d.label}` : ''}`,
                  locator: `value:${d.href}`,
                  detail: `${label}: ${d.shows} on ${pathOf(d.on)}, ${d.showsThere} on ${pathOf(d.elsewhere)}.`,
                },
                pages.find((p) => p.url === d.on && p.role === d.role) ?? home,
                'chromium',
              ),
            );
          } finally {
            await ctx.close().catch(() => {});
          }
        }
      } catch (e) {
        valueNotes.push(`Amounts that differ between pages could not be looked at again: ${(e as Error).message.split('\n')[0]}`);
      } finally {
        await vb.close().catch((e: unknown) => console.warn(`[scan] closing the values browser failed: ${(e as Error).message}`));
      }
    }

    // ---- 4d. the site's own API calls: inventory + passive checks (see api-testing) --------
    const hist = await loadHistory(db, scan.projectId, scanId);
    let apiBefore: ApiEndpoint[] = [];
    if (hist.previousScanId) {
      const [prev] = await db.select({ coverage: schema.scans.coverage }).from(schema.scans).where(eq(schema.scans.id, hist.previousScanId));
      apiBefore = (prev?.coverage as { api?: { endpoints?: ApiEndpoint[] } } | null)?.api?.endpoints ?? [];
    }
    const apiCalls = pages.flatMap((p) => (p.result?.api ?? []).map((call) => ({ page: p.url, ...(p.role ? { role: p.role } : {}), call })));
    const api = analyzeApi(apiCalls, apiBefore);
    for (const f of api.findings) {
      const p = pages.find((x) => x.url === f.page && x.role === f.role);
      if (p) cands.push(scope(f.candidate, p, 'chromium'));
    }

    // ---- 4d1. the site's own API description, held against its API (verified sites; openapi.ts) ----
    let apiSpec: SpecCheckResult | null = null;
    let apiCallsThatWork = 0;
    const apiNotes: string[] = [];
    if (verified && !isFile && /^https?:/.test(target) && steps.begin('api')) {
      await progress({ stage: 'api', percent: 87, message: "Looking for the site's API description and checking its documented reads…" }, true);
      try {
        apiSpec = await runSpecChecks({ origin: new URL(target).origin, fetch: sf, userAgent: opts.userAgent });
        for (const c of apiSpec.candidates) cands.push(scope(c, home, 'http'));
        const unread = apiSpec.skipped.filter((x) => x.path !== '*');
        if (unread.length) apiNotes.push(`${unread.length} documented API read(s) were not called (e.g. ${unread[0]!.path}: ${unread[0]!.reason}).`);
        for (const x of apiSpec.skipped.filter((y) => y.path === '*')) apiNotes.push(`The site's API description was found, but ${x.reason}.`);
      } catch (e) {
        apiNotes.push(`The site's API description could not be checked: ${(e as Error).message.split('\n')[0]}`);
      }
    }

    // ---- 4c3a. the change's API calls, past the UI (api-checks.ts) ----------------------------
    if (change && steps.begin('change-api')) {
      const apiAccounts = [...roles.keys(), ...(apiToken ? [API_TOKEN_ROLE] : [])];
      // A write planned for an account moved since then was planned from what it saw in the first place: its ids may be
      // that place's, so it is not sent.
      const plannedAll = change.plan.api ?? [];
      const planned = plannedAll.filter((c) => !(c.role && movedRoles.has(c.role) && c.method !== 'GET' && !c.readOnly));
      if (planned.length < plannedAll.length) change.notes.push(`${plannedAll.length - planned.length} planned API write(s) were not sent: they were planned before Proov went into the organization you named, from what it saw in the first one.`);
      const n = planned.length;
      if (!useBrowser) change.notes.push(n ? `The ${n} API check(s) need the browser pass, so they did not run.` : "The site's API was not checked: that needs the browser pass.");
      else if (!verified) change.notes.push(n ? `The ${n} API check(s) were not run: Proov calls a site's API past its pages only after its owner is verified (Sites → Verify).` : "The site's API was not checked: Proov calls an API past its pages only after the site's owner is verified (Sites → Verify).");
      else {
        const ab = new BrowserSession();
        try {
          await ab.open();
          const sweep = sweepChecks({
            origin: new URL(startUrl).origin,
            seen: [
              ...pages.flatMap((p) => (p.result?.api ?? []).map((call) => ({ method: call.method, url: call.url, ...(p.role ? { role: p.role } : {}), hasCredential: !!call.credentialParams?.length }))),
              ...(apiSpec?.reads ?? []).map((r) => ({ method: 'GET', url: r.url, hasCredential: false, ...(r.secured && apiAccounts[0] ? { role: apiAccounts[0] } : {}) })),
            ],
            routes: change.ctx.routes ?? [],
            planned,
            roles: apiAccounts,
          });
          const origin = new URL(startUrl).origin;
          const reach = {
            origin,
            site: target,
            headers: { 'user-agent': opts.userAgent, ...access },
            landingOf: (role: string) => roles.get(role)?.outcome?.landingUrl,
            apiToken: apiToken ? { role: API_TOKEN_ROLE, value: apiToken } : undefined,
            newContext: async (role?: string) => {
              const state = role ? roles.get(role)?.state : undefined;
              if (role && !state) return null;
              return ab.newContext({ allowPrivate, ...siteOpt, ...(state ? { storageState: state } : {}) });
            },
          };
          const graphqlAt = graphqlEndpoint(
            [
              ...planned.map((c) => c.url),
              ...pages.flatMap((p) => (p.result?.api ?? []).map((call) => call.url)),
              ...(change.ctx.routes ?? []).map((route) => addressOfRoute(origin, route)),
              ...(crawl?.startApi ? [`${origin}${crawl.startApi}`] : []),
            ],
            origin,
          );
          if (graphqlAt) {
            const reads = await graphqlReads(graphqlAt, apiAccounts[0], planned, reach);
            sweep.push(...reads.checks);
            if (reads.note) change.notes.push(reads.note);
          }
          const runs = await runApiChecks({
            ...reach,
            checks: planned,
            sweep,
            allowWrites: writeEnv === 'test',
            accountNames: new Map([...roles].flatMap(([role, r]) => (r.accountName ? [[role, r.accountName] as const] : []))),
            refuse: apiWriteRefusal,
            ...(gateway
              ? {
                  review: (c: ApiCheck, why: string, structure: string[]) => judgeFailure(gateway, { name: c.name, verify: c.verify, startUrl: c.url }, [why], why, `The structure of its answer:\n${structure.join('\n')}`, changeBrief(change.ctx)),
                  reviewPass: (c: ApiCheck, steps: string[], answer: string | null) => judgeApiPass(gateway, c, steps, answer),
                }
              : {}),
            onCheck: (i) => progress({ stage: 'browser', percent: 90, message: `Testing the change: API call ${i + 1} of ${n + sweep.length}…` }, true),
          });
          for (const run of runs) {
            changeResults.push(run.result);
            apiCallsThatWork += run.proved;
            for (const c of run.candidates) cands.push(scope(c, home, 'http'));
          }
        } catch (e) {
          change.notes.push(`The API checks could not run: ${(e as Error).message.split('\n')[0]}`);
        } finally {
          await ab.close().catch((e: unknown) => console.warn(`[scan] closing the API browser failed: ${(e as Error).message}`));
        }
      }
    }

    // ---- 4c3b. a change to sign-in: the fixed login checks, from each test account (auth-checks.ts) ----
    if (change && authChanged(change.ctx) && steps.begin('change-login')) {
      if (!roles.size) {
        if (!apiToken) change.notes.push('This change touches signing in, but the site has no saved test login, so Proov could not test it. Add one (Sites → Logins).');
      }
      else if (!useBrowser) change.notes.push('The login checks need the browser pass, so they did not run.');
      else if (!verified) change.notes.push('The login checks were not run: Proov tests signing in only after the site\'s owner is verified (Sites → Verify).');
      else {
        const lb = new BrowserSession();
        try {
          await lb.open();
          const auth = await runAuthChecks({
            session: lb,
            roles,
            pages: pages.map((p) => ({ url: p.url, status: p.status, ...(p.role ? { role: p.role } : {}) })),
            allowWrites: checkWrites,
            testSite: envType === 'test',
            origin: new URL(startUrl).origin,
            newContext: async (role) => {
              const state = role ? roles.get(role)?.state : undefined;
              if (role && !state) return null;
              return lb.newContext({ allowPrivate, ...siteOpt, ...(state ? { storageState: state } : {}) });
            },
            onCheck: (what) => progress({ stage: 'browser', percent: 90, message: `Testing the change's sign-in: ${what}…` }, true),
          });
          changeResults.push(...auth.results);
          for (const c of auth.candidates) cands.push(scope(c, home, 'chromium'));
        } catch (e) {
          change.notes.push(`The login checks could not run: ${(e as Error).message.split('\n')[0]}`);
        } finally {
          await lb.close().catch((e: unknown) => console.warn(`[scan] closing the login browser failed: ${(e as Error).message}`));
        }
      }
    }

    // ---- 4d2. page speed against the site's own past (speed-history.ts) --------------------
    const earlierScans = await db
      .select({ id: schema.scans.id })
      .from(schema.scans)
      .where(and(eq(schema.scans.projectId, scan.projectId), eq(schema.scans.status, 'done'), ne(schema.scans.id, scanId)))
      .orderBy(desc(schema.scans.createdAt))
      .limit(3);
    if (earlierScans.length) {
      const before = await db
        .select({ url: schema.pages.url, role: schema.pageResults.role, metrics: schema.pageResults.metrics })
        .from(schema.pageResults)
        .innerJoin(schema.pages, eq(schema.pages.id, schema.pageResults.pageId))
        .where(inArray(schema.pageResults.scanId, earlierScans.map((x) => x.id)));
      const changes = speedChanges(
        pages.filter((p) => p.full && p.result?.metrics).map((p) => ({ url: p.url, ...(p.role ? { role: p.role } : {}), metrics: p.result!.metrics })),
        before.flatMap((r) => (r.url ? [{ url: r.url, ...(r.role ? { role: r.role } : {}), metrics: r.metrics }] : [])),
      );
      for (const c of changes) {
        const p = pages.find((x) => x.url === c.url && x.role === c.role);
        if (p) cands.push(scope(c.candidate, p, 'chromium'));
      }
    }

    // ---- 4e. many users at once (opt-in, verified owners only; see concurrency.ts) ----------
    let concurrency: ConcurrencyReport | null = null;
    const loadNotes: string[] = [];
    const wantSessions = so.concurrency?.sessions;
    if (wantSessions && !verified) loadNotes.push('The many-users test was asked for, but it only runs on sites whose owner is verified.');
    if (wantSessions && verified && useBrowser && steps.begin('many')) {
      const ls = new BrowserSession();
      try {
        await ls.open();
        await progress({ stage: 'browser', percent: 89, message: 'Testing with many users at once…' }, true);
        const r = await runConcurrency({
          session: ls,
          envType: writeEnv,
          sessions: wantSessions,
          roles,
          pages: pages.filter((p) => p.full && p.tested && !p.result?.error).map((p) => ({ url: p.url, ...(p.role ? { role: p.role } : {}) })),
          endpoints: api.endpoints,
          visitorContext: () => ls.newContext({ allowPrivate: allowPrivate || isFile, ...siteOpt }),
          siteHeaders: access,
          onProgress: (m) => void progress({ stage: 'browser', percent: 89, message: m }),
        });
        concurrency = r.report;
        if (r.report.stopped) loadNotes.push(`Many users at once: ${r.report.stopped}`);
        for (const f of r.findings) {
          const p = pages.find((x) => x.url === f.url && x.role === f.role) ?? pages.find((x) => x.tested && x.role === f.role) ?? pages.find((x) => x.tested);
          if (p) cands.push(scope(f.candidate, p, 'chromium'));
        }
      } catch (e) {
        loadNotes.push(`The many-users test could not run: ${(e as Error).message.split('\n')[0]}`);
      } finally {
        await ls.close().catch((e: unknown) => console.warn(`[scan] closing the many-users browser failed: ${(e as Error).message}`));
      }
    }

    // ---- 4e2. each test login once more on a phone (role-session.ts) ------------------------
    // Last but the places of each account: on a site that allows one session per account, a new login
    // ends the one the scan used. Only a refusal or a missing form counts against the site; a
    // CAPTCHA or an unreachable page on the phone is noted, not reported.
    const phoneLogins: { role: string; ok: boolean }[] = [];
    const tryLogins = [...roles].filter(([role]) => logins.find((l) => l.role === role)?.ok);
    if (useBrowser && tryLogins.length && steps.begin('phone-logins')) {
      const lb = new BrowserSession();
      try {
        await lb.open();
        await progress({ stage: 'browser', percent: 89, message: 'Logging in once more on a phone…' }, true);
        for (const [role, run] of tryLogins) {
          const first = await run.loginOnPhone(lb);
          if (!first) continue;
          phoneLogins.push({ role, ok: first.ok });
          if (first.ok) continue;
          if (first.failure !== 'no-form' && first.failure !== 'rejected') {
            loginNotes.push(`Logging in as "${role}" on a phone could not be checked: ${first.message}`);
            continue;
          }
          const again = await run.loginOnPhone(lb);
          const p = pages.find((x) => x.role === role && x.tested) ?? home;
          cands.push(
            scope(
              {
                detector: 'logins',
                ruleId: 'mobile-login-fails',
                category: 'responsive',
                severity: 'S2',
                oracle: 'purpose',
                deterministic: false,
                reproductions: again && !again.ok ? 2 : 1,
                viewport: 'mobile',
                setup: 'Use a phone (390 × 844, touch)',
                title: `Logging in as "${role}" fails on a phone`,
                locator: `login:${role}`,
                detail: `The same test account logs in on a computer. On a 390px phone: ${first.message}`,
              },
              p,
              'chromium',
              'mobile',
            ),
          );
        }
      } catch (e) {
        loginNotes.push(`Logging in on a phone could not be checked: ${(e as Error).message.split('\n')[0]}`);
      } finally {
        await lb.close().catch((e: unknown) => console.warn(`[scan] closing the phone-login browser failed: ${(e as Error).message}`));
      }
    }
    if (phoneLogins.length) {
      phone ??= { pages: 0, menu: [], sliders: { tested: 0, autoplay: 0 } };
      phone.logins = phoneLogins;
    }

    // ---- 4e2. the owner's answers (questions.ts): the stuck journeys again, told what they said -------------
    // Before the places pass, which may switch the account: these work in the place the scan is in.
    // Something is still to hear: a question the first round did not have the answer to, or the organization.
    const toHear = questions.some((q) => q.kind !== 'place' && !heard.has(q.id)) || (!!placeHeld && !placeSettled);
    if (asking && toHear && journeys && gateway && journeyInput && steps.begin('answers')) {
      const done = journeys;
      const input = journeyInput;
      questions = await waitForAnswers(db, scanId, {
        until: asking.at + (opts.answerWaitMs ?? ANSWER_WAIT_MS),
        going: () => !steps.stopping,
        tick: (left, open) =>
          progress({ stage: 'browser', percent: 90, message: `Waiting for your ${open === 1 ? 'answer' : `${open} answers`} on this page; Proov goes on without ${open === 1 ? 'it' : 'them'} in ${Math.max(1, Math.ceil(left / 60_000))} min…` }, true),
      });
      for (const q of questions.filter((x) => !x.answer)) done.notes.push(`Proov asked "${q.ask}" and had no answer${q.skipped ? ' (you let it go on)' : ' in time'}, so it went on without one.`);
      // Named only now, after the journeys and forms: the create journeys run there below.
      const named = await readPlace(questions, done.notes);
      if (named && !named.here) done.notes.push(elsewhereNamed(named, ''));
      placeNamed = named ?? placeNamed;
      const late = named?.here && !heldAll.some((h) => h.why === 'strayed' && h.role === named.role) ? placeHeld : null;
      // Near its time limit or asked to stop, the scan starts nothing more.
      if (steps.stopping) done.notes.push('The scan was ending, so the journeys were not walked again with your answers.');
      else {
        try {
          // Walked again: a journey an answer the first round did not have is about, told every answer.
          const fresh = questions.filter((q) => !heard.has(q.id));
          const again = journeyPlan.flatMap((j, i) => (answersFor(i, fresh).length ? [{ i, check: { ...j, owner: answersFor(i, questions) } }] : []));
          if (again.length) {
            const runs = await walk(gateway, again.map((a) => a.check), { shots: 'journeys', shotName: (k) => `answered-${again[k]!.i}`, refuse: journeyRefuse, message: (k, c) => `With your answers, journey ${k + 1} of ${again.length}: ${c.name}…` });
            for (const [k, run] of runs.entries()) {
              const i = again[k]!.i;
              done.results[i] = run.result;
              journeyFinding(run, i);
            }
          }
          // The place the scan chose by itself, now named by the owner: its create journeys save test records there.
          if (late && writeEnvironment(envType, { verified, held: false }) === 'test') {
            const role = late.role;
            await progress({ stage: 'browser', percent: 90, message: `Planning what to create in ${late.chose.slice(0, 60)}…` }, true);
            const plan = await planJourneys(gateway, profile, { ...input, roles: input.roles.filter((r) => r.name === role), pages: input.pages.filter((p) => p.role === role), ...(input.opens ? { opens: input.opens.filter((o) => o.role === role) } : {}), max: journeyBudget(maxPages), writes: true, owner: answersFor(null, questions) });
            if (plan.note) done.notes.push(plan.note);
            const creates = plan.journeys.filter((j) => j.role === role).map((j) => ({ ...j, owner: answersFor(null, questions) }));
            if (creates.length) {
              done.notes.push(`You named "${late.chose}" late in the scan, the organization it was in, so the journeys after that could save their test records there. Its forms had already been checked without sending; the next scan sends them.`);
              // A restarted scan never sends test data twice.
              await db.update(schema.scans).set({ coverage: { writesBegan: true } }).where(eq(schema.scans.id, scanId));
              const from = done.results.length;
              const runs = await walk(gateway, creates, { shots: 'journeys', writes: true, shotName: (k) => String(from + k), refuse: journeyRefuse, message: (k, c) => `In ${late.chose.slice(0, 40)}, journey ${k + 1} of ${creates.length}: ${c.name}…` });
              for (const [k, run] of runs.entries()) {
                done.results.push(run.result);
                journeyFinding(run, from + k);
              }
            }
          }
        } catch (e) {
          done.notes.push(`The journeys with your answers could not be walked: ${(e as Error).message.split('\n')[0]}`);
        }
      }
    }

    // ---- 4e3. every place the account works in (places.ts) --------------------------------
    // Last, as entering another place may switch the account: nothing of the scan's own testing follows it there.
    const placesTables: PlacesTable[] = [];
    if (gateway && useBrowser && placeRuns.length && steps.begin('places')) {
      const pb = new BrowserSession();
      try {
        await pb.open();
        const origin = new URL(startUrl).origin;
        const onSite = (u: string) => isOnSite(u, target);
        for (const pr of placeRuns) {
          const names = pr.others.slice(0, MAX_OTHER_PLACES);
          if (!names.length) continue;
          // Each entry is a login of its own, on the account's own sign-in clock: one with an authenticator code waits for
          // the next code, as one may be refused again.
          const login = async () => {
            const run = new RoleSession(pr.loginId, pr.role, pr.creds, { allowPrivate, ...siteOpt }, roles.get(pr.role)?.clock);
            const out = await run.login(pb);
            return { run, out };
          };
          const others: Place[] = [];
          for (const [k, name] of names.entries()) {
            await progress({ stage: 'browser', percent: 90, message: `As "${pr.role}", entering place ${k + 1} of ${names.length}: ${name.slice(0, 60)}…` }, true);
            const { run, out } = await login();
            if (!out.ok) {
              others.push({ name, entered: false, confirmed: false, why: out.message, found: new Map(), states: 0 });
              continue;
            }
            const s = await scoutApp({ gateway, browser: run.scoutBrowser(pb, journeyRefusal), landing: out.landingUrl, origin, onSite, allowWrites: entryWrites, choose: name, maxScreens: pr.main.found.size, checks: false, log: (m) => console.warn(`[places] ${pr.role} in ${name}: ${m}`) });
            others.push(placeFrom(name, s, { named: true }));
          }
          const places = [pr.main, ...others];
          const table = tableOf(pr.role, places);
          // An app may keep the chosen place on the account rather than the session: each place is entered again right before
          // its own address checks, and the place the scan tested comes last, so the account is left where the scan found it.
          for (const i of [...places.keys()].slice(1).concat(0)) {
            const place = places[i]!;
            if (!place.entered) continue;
            await progress({ stage: 'browser', percent: 90, message: `As "${pr.role}" in ${place.name.slice(0, 60)}, opening by their address the sections its menus did not show…` }, true);
            const { run, out } = await login();
            const inside = out.ok ? await enterApp({ gateway, browser: run.scoutBrowser(pb, journeyRefusal), landing: out.landingUrl, origin, onSite, allowWrites: entryWrites, choose: place.name }) : null;
            // Inside, but not seen picking this place (the app went straight to the last one used, or another was picked): nothing is put down to it.
            if (!inside?.entered || !inside.state || inside.named !== true) {
              if (i === 0) loginNotes.push(`After comparing the places of "${pr.role}", Proov could not confirm it took the account back into "${pr.main.name}" (${inside?.why ?? (out.ok ? "it was not seen choosing it" : out.message)}), so a recording of a bug page may show another place.`);
              continue;
            }
            await checkByAddress(table, i, inside.state, new URL(inside.landing ?? out.landingUrl).origin, run.scoutBrowser(pb, journeyRefusal));
            const tested = roles.get(pr.role);
            if (i === 0 && tested && !movedRoles.has(pr.role)) tested.state = inside.state;
          }
          // An account moved where the owner said is left there: it signs in again by the way in that took it there.
          const tested = roles.get(pr.role);
          if (tested && movedRoles.has(pr.role) && !(await tested.login(pb)).ok) loginNotes.push(`After comparing the places of "${pr.role}", Proov could not sign it in again into the organization you named, so a recording of a bug page may show another place.`);
          placesTables.push(table);
          for (const hole of openOnlyByAddress(table)) {
            const p = pages.find((x) => x.role === pr.role && x.tested && routePattern(x.url) === hole.route) ?? pages.find((x) => x.role === pr.role && x.tested) ?? home;
            cands.push(
              scope(
                {
                  detector: 'places',
                  ruleId: 'opens-only-by-address',
                  category: 'security',
                  severity: 'S2',
                  oracle: 'purpose',
                  deterministic: true,
                  needsReview: true,
                  title: `${hole.route} opens by its address as "${pr.role}" in "${hole.place.slice(0, 60)}", whose menus do not offer it`,
                  locator: `place:${hole.route}`,
                  detail: `Logged in as "${pr.role}" in "${hole.place}", ${hole.example} opened by its address, though Proov's walk of that place's menus did not reach it; in ${hole.shownIn.join(", ")} they do. If "${hole.place}" should not see it, this is a permissions hole; if it should, its menu may be missing the way there; and if the app took the account into another place on opening it, neither.`,
                },
                { ...p, url: hole.example },
                'chromium',
              ),
            );
          }
        }
      } catch (e) {
        loginNotes.push(`Comparing the account's places could not finish: ${(e as Error).message.split("\n")[0]}`);
      } finally {
        await pb.close().catch((e: unknown) => console.warn(`[scan] closing the places browser failed: ${(e as Error).message}`));
      }
    }

    // ---- 5. group, 6. history ------------------------------------------------------------
    steps.end();
    if (steps.stopping === 'asked' && !pages.some((p) => p.tested)) return await fail('You stopped the scan before any page was tested.');
    await progress(
      { stage: 'verify', percent: 91, message: 'Grouping and verifying findings…', pagesDone: testable.length, pagesTotal: testable.length, issuesSoFar: cands.length, recent },
      true,
    );
    await recheckFailedResources(cands, { userAgent: opts.userAgent, fetchImpl: sf });
    const groups = groupCandidates(cands);
    // "Not a bug here" lessons: rules people keep rejecting on this kind of site go to review.
    await applyLessons(db, groups, contextsOf(profile));
    // AI steps share one per-scan gateway (one budget), and never break the scan.
    if (gateway) {
      try {
        await aiVerify(gateway, groups);
      } catch (e) {
        console.warn(`[scan] AI verification skipped: ${(e as Error).message.split('\n')[0]}`);
      }
      try {
        await aiTriage(gateway, groups);
      } catch (e) {
        console.warn(`[scan] AI triage skipped: ${(e as Error).message.split('\n')[0]}`);
      }
      try {
        const kindHint = appBrief?.kinds.join(', ') || [profile?.platform, profile?.primary].filter(Boolean).join(' ') || 'any';
        const { lessons } = steps.stopping ? { lessons: [] } : await abstractFindings(gateway, groups, kindHint);
        if (lessons.length) await curate(dbLessonStore(db), lessons, makeGrader(gateway));
      } catch (e) {
        console.warn(`[scan] AI lesson learning skipped: ${(e as Error).message.split('\n')[0]}`);
      }
    }
    for (const g of groups) g.finding.historyStatus = classify(g.finding.fingerprint, hist);
    const currentFps = new Set(groups.filter((g) => g.finding.type !== 'needs-review').map((g) => g.finding.fingerprint));
    const lookedAt = new Set(pages.filter((p) => p.tested && !p.result?.error).map((p) => normalizeUrl(p.url) ?? p.url));
    const fixed = steps.unfinished ? [] : fixedSince(currentFps, hist, (url) => lookedAt.has(normalizeUrl(url) ?? url));

    // ---- 7. checklist, verdict, scores --------------------------------------------------
    const tested = pages.filter((p) => p.tested);
    const ran: ScanActivity = {
      pages: tested.length,
      controls: pages.reduce((s, p) => s + (p.result?.elements.tested ?? 0), 0),
      actionsChecked: pages.reduce((s, p) => s + (p.result?.checked.actions ?? 0), 0),
      entriesReadBack: formReports.reduce((n, f) => n + (f.readBack ?? 0), 0),
      listsSearched: pages.filter((p) => p.result?.checked.listSearched).length,
      timesChecked: timeZone?.checked ?? 0,
      mediaChecked: pages.reduce((s, p) => s + (p.result?.checked.media ?? 0), 0) + (embedsSeen?.checked ?? 0),
    };
    const checklist = buildChecklist(groups, { profile, facts, homeOk, browserRan, isFile, ran, localAddress: !isFile && isPrivateOrReservedHost(new URL(startUrl).hostname), journeys: journeys?.results ?? [], ...(apiOnly ? { apiOnly: { https: startUrl.startsWith('https:'), apiChecksThatWork: apiCallsThatWork + (apiSpec?.answered ?? 0), homeMissing: !!crawl?.startApi && !apiToken } } : {}) });
    if (steps.unfinished) checklist.push(unfinishedRow(steps));
    // Before any score: did this scan test the app, or only its front door?
    const skeptic = so.onlyPage || so.change || apiOnly || isFile || steps.stopping
      ? null
      : await askSkeptic(gateway, {
          pages: tested.map((p) => ({ path: new URL(p.url).pathname + new URL(p.url).hash, title: p.title ?? null, ...(p.role ? { role: p.role } : {}), shows: p.result?.shows ?? '' })),
          logins: logins.map((l) => ({ role: l.role, ok: l.ok, ...(l.landingUrl ? { landing: l.landingUrl } : {}), ...(l.entered !== undefined ? { entered: l.entered } : {}) })),
          notes: loginNotes,
        });
    const appNotReached = skeptic && !skeptic.reached ? skeptic.why : null;
    if (appNotReached) checklist.push({ key: 'app-reached', label: 'The app itself was tested', blocking: true, state: 'failed', note: appNotReached });
    const verdict = computeVerdict(
      checklist,
      groups
        .filter((g) => g.finding.type === 'bug')
        .map((g) => ({ severity: g.finding.severity, owner: g.finding.owner, onCriticalFlow: g.finding.onCriticalFlow, customerStatus: g.finding.customerStatus })),
    );
    const checksRun = checksRunOf(checklist);
    const tooLittleTested = tooLittleToScore(checksRun);
    // A score of a sign-in page says nothing about the app, and one of too little tested says too little: neither is given.
    const scores = appNotReached || tooLittleTested ? {} : computeScores(groups, checklist);

    // ---- 8. store pages + results + screenshots ------------------------------------------
    await progress({ stage: 'store', percent: 93, message: 'Saving screenshots and comparing them with the last scan…' }, true);
    const pageIds = new Map<string, string>();
    const pageShotKey = new Map<string, string>();
    // The same pages in the site's previous scan, to show what looks different now.
    const previousShots = new Map<string, { viewport: string; key: string }[]>();
    if (hist.previousScanId) {
      const prev = await db
        .select({ pageId: schema.pageResults.pageId, role: schema.pageResults.role, shots: schema.pageResults.screenshots })
        .from(schema.pageResults)
        .where(eq(schema.pageResults.scanId, hist.previousScanId));
      for (const r of prev) previousShots.set(`${r.pageId}|${r.role ?? ''}`, r.shots ?? []);
    }
    const compareWithPrevious = async (pageId: string, p: PageWork, idx: number): Promise<NonNullable<typeof schema.pageResults.$inferInsert.visual> | null> => {
      const before = previousShots.get(`${pageId}|${p.role ?? ''}`);
      if (!before || !hist.previousScanId) return null;
      const out: { viewport: string; changedPercent: number; previousKey: string; diffKey?: string }[] = [];
      for (const viewport of ['desktop', 'mobile']) {
        const prev = before.find((x) => x.viewport === viewport);
        const cur = p.savedShots?.find((x) => x.viewport === viewport);
        if (!prev || !cur) continue;
        try {
          const [a, b] = await Promise.all([storage.get(prev.key), storage.get(cur.key)]);
          const c = a && b ? compareShots(a.body, b.body) : null;
          if (!c) continue;
          const diffKey = `scans/${scanId}/pages/${idx}-diff-${viewport}.jpg`;
          const keep = c.changedPercent >= 0.5 && (await saveShot(diffKey, c.diff));
          out.push({ viewport, changedPercent: c.changedPercent, previousKey: prev.key, ...(keep ? { diffKey } : {}) });
        } catch (e) {
          // Information only: a comparison that cannot run leaves the page without one.
          console.warn(`[scan] screenshot comparison failed for ${p.url}: ${(e as Error).message}`);
        }
      }
      return out.length ? { previousScanId: hist.previousScanId, shots: out } : null;
    };
    for (let i = 0; i < pages.length; i++) {
      const p = pages[i]!;
      const hostOf = isFile ? 'local' : new URL(p.url).host;
      const [existing] = await db
        .select({ id: schema.pages.id })
        .from(schema.pages)
        .where(and(eq(schema.pages.projectId, scan.projectId), eq(schema.pages.url, p.url)))
        .limit(1);
      let pageId = existing?.id;
      if (pageId) {
        await db.update(schema.pages).set({ title: p.title, routePattern: p.pattern, representative: p.representative, templateFingerprint: p.skeleton }).where(eq(schema.pages.id, pageId));
      } else {
        const [row] = await db
          .insert(schema.pages)
          .values({
            projectId: scan.projectId,
            host: hostOf,
            url: p.url,
            title: p.title,
            routePattern: isFile ? '/' : p.pattern || routePattern(p.url),
            locale: p.locale,
            foundBy: p.foundBy,
            role: p.role ?? null,
            representative: p.representative,
            templateFingerprint: p.skeleton,
          })
          .returning({ id: schema.pages.id });
        pageId = row!.id;
      }
      pageIds.set(p.key, pageId);

      const shots = p.savedShots ?? [];
      const desktopShot = shots.find((x) => x.viewport === 'desktop');
      if (desktopShot) pageShotKey.set(p.key, desktopShot.key);
      const bugsHere = groups.filter((g) => g.pageKeys.includes(p.key) && g.finding.type === 'bug');
      const status = !p.tested ? (p.status >= 400 ? 'issues' : 'not-tested') : bugsHere.length ? 'issues' : 'pass';
      await db.insert(schema.pageResults).values({
        scanId,
        pageId,
        depth: p.full ? 'full' : 'light',
        status,
        role: p.role ?? null,
        httpStatus: p.result?.httpStatus ?? p.status,
        elementsTested: p.result?.elements.tested ?? 0,
        elementsTotal: p.result?.elements.total ?? 0,
        screenshots: shots,
        metrics: (p.result?.metrics ?? null) as unknown as Record<string, number> | null,
        notTestedReason: p.notTestedReason ?? (p.result?.elements.skipped.length ? `skipped ${p.result.elements.skipped.length} control(s) by safety rules` : null),
        checkErrors: p.result?.checkErrors.length ? p.result.checkErrors : null,
        // The control labels were only for comparing engines: not stored.
        screens: p.result?.screens.length ? p.result.screens.map(({ controls: _controls, ...x }) => x) : null,
        evidence: p.result && (p.result.evidence.network.length || p.result.evidence.console.length) ? p.result.evidence : null,
        visual: withEngines(await compareWithPrevious(pageId, p, i), p, hist.previousScanId),
      });
    }

    // ---- findings + evidence ----
    if (groups.length) {
      const rows = await db
        .insert(schema.findings)
        .values(
          groups.map((g) => ({
            scanId,
            pageId: pageIds.get(g.pageKeys[0] ?? '') ?? null,
            fingerprint: g.finding.fingerprint,
            ruleId: g.ruleId,
            affectedPages: g.pageUrls.length,
            type: g.finding.type,
            title: g.finding.title,
            url: g.finding.url,
            category: g.finding.category,
            severity: g.finding.severity,
            confidence: g.finding.confidence,
            oracle: g.finding.oracle,
            owner: g.finding.owner,
            onCriticalFlow: g.finding.onCriticalFlow,
            env: g.finding.env as unknown as Record<string, unknown>,
            steps: [...g.finding.steps, ...(g.pageUrls.length > 1 ? [`All affected pages: ${g.pageUrls.slice(0, 25).join(' , ')}`] : [])],
            expected: g.finding.expected,
            actual: g.finding.actual,
            reproductions: g.finding.reproductions,
            fixHint: g.finding.fixHint,
            historyStatus: g.finding.historyStatus,
            customerStatus: g.finding.customerStatus,
            deterministic: g.finding.deterministic,
            ...(g.reviewReason ? { reviewReason: g.reviewReason } : {}),
          })),
        )
        .returning({ id: schema.findings.id });
      for (let i = 0; i < groups.length; i++) {
        const g = groups[i]!;
        const findingId = rows[i]?.id;
        if (!findingId) continue;
        if (g.shot) {
          const key = `scans/${scanId}/findings/${i}.jpg`;
          if (await saveShot(key, g.shot)) await db.insert(schema.evidence).values({ findingId, type: 'screenshot', objectKey: key });
        }
        const pageShot = pageShotKey.get(g.pageKeys[0] ?? '');
        if (pageShot) await db.insert(schema.evidence).values({ findingId, type: 'page-screenshot', objectKey: pageShot });
      }

      // ---- 8b. video + trace of each page with a confirmed bug (worst first, at most 8) ----
      const bugPages = new Map<string, { worst: number; ids: string[] }>();
      groups.forEach((g, i) => {
        const key = g.pageKeys[0];
        const id = rows[i]?.id;
        if (g.finding.type !== 'bug' || !key || !id) return;
        const e = bugPages.get(key) ?? { worst: 9, ids: [] };
        e.worst = Math.min(e.worst, Number(g.finding.severity.slice(1)));
        e.ids.push(id);
        bugPages.set(key, e);
      });
      const toRecord = [...bugPages.entries()].sort((a, b) => a[1].worst - b[1].worst).slice(0, 8);
      if (useBrowser && toRecord.length && !steps.stopping) {
        await progress({ stage: 'store', percent: 95, message: 'Recording a video and trace of the pages with bugs…' }, true);
        const es = new BrowserSession();
        try {
          await es.open();
          for (const [n, [pageKey, { ids }]] of toRecord.entries()) {
            const p = pages.find((x) => x.key === pageKey);
            // A page of the first place, opened in the place the owner named, may show something else than the bug.
            if (!p || outOfPlace(p.role, p.url)) continue;
            const state = p.role ? roles.get(p.role)?.state : undefined;
            const rec = await recordPage(es, p.url, { allowPrivate: allowPrivate || isFile, ...siteOpt, ...(state ? { storageState: state } : {}) });
            const saved: { type: string; key: string }[] = [];
            for (const [type, body, key, mime] of [
              ['video', rec.video, `scans/${scanId}/evidence/${n}.webm`, 'video/webm'],
              ['trace', rec.trace, `scans/${scanId}/evidence/${n}-trace.zip`, 'application/zip'],
            ] as const) {
              if (!body) continue;
              try {
                await storage.put(key, body, mime);
                saved.push({ type, key });
              } catch (e) {
                shotErrors.push((e as Error).message);
              }
            }
            for (const findingId of ids) for (const s of saved) await db.insert(schema.evidence).values({ findingId, type: s.type, objectKey: s.key });
          }
        } catch (e) {
          console.warn(`[scan] recording evidence failed: ${(e as Error).message.split('\n')[0]}`);
        } finally {
          await es.close().catch((e: unknown) => console.warn(`[scan] closing the evidence browser failed: ${(e as Error).message}`));
        }
      }
    }

    // ---- recurring issues (deterministic experience library) ----
    const byRule = new Map<string, { n: number; g: (typeof groups)[number] }>();
    for (const g of groups) {
      if (g.finding.type !== 'bug') continue;
      const cur = byRule.get(g.ruleId);
      byRule.set(g.ruleId, { n: (cur?.n ?? 0) + 1, g: cur?.g ?? g });
    }
    for (const [ruleId, { n, g }] of byRule) {
      await db
        .insert(schema.issuePatterns)
        .values({ ruleId, category: g.finding.category, severity: g.finding.severity, sitesSeen: 1, occurrences: n })
        .onConflictDoUpdate({
          target: schema.issuePatterns.ruleId,
          set: {
            sitesSeen: sql`${schema.issuePatterns.sitesSeen} + 1`,
            occurrences: sql`${schema.issuePatterns.occurrences} + ${n}`,
            lastSeenAt: new Date(),
          },
        });
    }

    // ---- coverage + finish ----
    const notCovered: string[] = [...(appNotReached ? [appNotReached] : []), ...(tooLittleTested ? [tooLittleTested] : []), ...steps.notCovered(), ...valueNotes, ...(apiOnly ? [crawl?.startApi ? `The home address answered no page, and ${crawl.startApi} answers as an API, so only its API was tested.` : 'This address answers JSON and has no pages, so only its API was tested.'] : [])];
    if (crawl?.capped) notCovered.push(so.onlyPage ? `Only this page was tested (as asked); ${crawl.notOpened} linked page(s) were not opened.` : `${crawl.notOpened} more page(s) were discovered but not tested (page cap ${maxPages}).`);
    if (crawl?.skippedByRobots.length) notCovered.push(`${crawl.skippedByRobots.length} page(s) skipped because robots.txt disallows them.`);
    const lightOnly = tested.filter((p) => !p.full).length;
    if (lightOnly) {
      notCovered.push(
        `${lightOnly} page(s) got light checks only (${lightBrowser ? 'screenshots, errors, overflow and HTML checks' : 'HTML checks'}; same template as a fully tested page, or over the full-test cap of ${maxFull}).`,
      );
    }
    const failedChecks = new Map<string, number>();
    for (const p of pages) for (const e of p.result?.checkErrors ?? []) failedChecks.set(e.split(':')[0]!, (failedChecks.get(e.split(':')[0]!) ?? 0) + 1);
    if (failedChecks.size) {
      notCovered.push(`Some checks could not run: ${[...failedChecks].map(([name, n]) => `${name} on ${n} page(s)`).join(', ')} — those areas are untested there, not passed.`);
    }
    const timedOut = pages.filter((p) => p.result?.error?.startsWith('page timed out')).length;
    if (timedOut) notCovered.push(`${timedOut} page(s) hit the per-page time limit and got light checks only.`);
    if (browserLaunchError) notCovered.push(`The browser could not start (${browserLaunchError}) — pages got HTML checks only.`);
    if (shotErrors.length) notCovered.push(`${shotErrors.length} screenshot(s) could not be saved (storage error: ${shotErrors[0]}) — the findings are complete, the pictures are missing.`);
    for (const l of logins) l.relogins = roles.get(l.role)?.relogins ?? 0;
    notCovered.push(...accessNotes, ...loginNotes, ...(journeys ? [] : placeNotes), ...formNotes, ...flowNotes, ...loadNotes, ...apiNotes, ...conditionNotes.slice(0, 5));
    const needsFlows = checklist.find((c) => c.key === 'business-flows')?.state === 'not-testable';
    if (needsFlows) {
      notCovered.push(
        journeys
          ? 'Not every main journey could be walked to its end (the Journeys section says why).'
          : gateway
            ? 'Journeys across several pages (checkout, the app behind a login) — not walked in this scan.'
            : 'Journeys across several pages (checkout, the app behind a login) — need the AI (Claude key) or a recorded flow.',
      );
    }
    if (profile.signals.hasSignup) notCovered.push('Signing up — Proov never creates accounts; record a flow on a test site to cover it.');
    if (!verified) notCovered.push('Clicking through controls (dead-click checks) — verify domain ownership to enable active checks.');
    notCovered.push(...engineNotes);
    // What this says depends on what was asked for, not only on what ran (an engine that failed to
    // start already has its own note above).
    if (enginesUsed.some((e) => e.startsWith('WebKit'))) notCovered.push("Real iPhones and Android phones — the key pages were checked in Safari's engine (WebKit), not on real devices.");
    else if (!(useBrowser ? (so.engines ?? []) : []).length) notCovered.push('Safari (WebKit) and Firefox — not used in this scan (tick them, or run a Deep scan); real phones are not covered.');
    else notCovered.push("Real iPhones and Android phones — not covered; Safari's engine (WebKit) did not run in this scan.");
    // Front-end libraries seen on any page, with how many published advisories cover each.
    const libraries = [...new Map(pages.flatMap((p) => p.result?.libraries ?? []).map((l) => [`${l.id}@${l.version}`, l])).values()].map((l) => ({
      name: l.name,
      version: l.version,
      advisories: advisoriesFor(l.id, l.version).length,
    }));
    const elementsTested = ran.controls;
    const elementsTotal = pages.reduce((s, p) => s + (p.result?.elements.total ?? 0), 0);
    const foundWithRules = groups.map((g) => ({ ...g.finding, ruleId: g.ruleId }));
    changeResults.splice(0, changeResults.length, ...withContradictions(changeResults, foundWithRules));
    // A ticket that asked for this test (its webhook) gets the result as a comment.
    if (change?.ctx.reportTo && opts.commentOnTicket && opts.vaultKey) {
      const comment = changeComment(changeResults, change.notes, opts.reportUrl?.(scanId), alsoFoundOf(foundWithRules, !!hist.previousScanId, verified), steps.unfinished ? steps.notCovered() : []);
      change.notes.push(await postTicketComment(db, opts.vaultKey, change.ctx.trackerProjectId ?? scan.projectId, change.ctx.reportTo, comment, opts.commentOnTicket));
    }
    const coverage = {
      // What this run was, so a report can be reproduced: engine, screens, languages, mode.
      context: {
        engine: engineVersion,
        engines: [engineVersion, ...enginesUsed].filter((x): x is string => !!x),
        screens: SCREENS.map((x) => `${x.width}×${x.height}`),
        locales: profile.locales,
        environment: envType,
        userAgent: opts.userAgent,
        pagesAtOnce: workerCount,
        timezone: 'UTC',
        loggedInAs: [...roles.keys()],
        siteAccess: { bypassHeader: !!access[BYPASS_HEADER], stagingPassword: !!access['authorization'] },
      },
      // Public pages found, plus the pages only a logged-in account reaches.
      pagesDiscovered: (crawl?.discoveredTotal ?? 1) + logins.reduce((n, l) => n + l.pages, 0),
      pagesTested: tested.length,
      pagesFull: pages.filter((p) => p.full).length,
      pagesLight: lightOnly,
      pagesLoggedIn: tested.filter((p) => p.role).length,
      api: {
        calls: apiCalls.length,
        endpoints: api.endpoints,
        ...(apiSpec?.specUrl ? { spec: { url: apiSpec.specUrl, operations: apiSpec.operations, checked: apiSpec.checked, skipped: apiSpec.skipped.slice(0, 50) } } : {}),
      },
      libraries,
      ...(concurrency ? { concurrency } : {}),
      ...(conditions ? { conditions } : {}),
      ...(phone ? { phone } : {}),
      ...(timeZone ? { timeZone } : {}),
      ...(change
        ? {
            change: {
              ...(change.ctx.summary ? { summary: change.ctx.summary.slice(0, 2000) } : {}),
              ...(change.ctx.ticket ? { ticket: { key: change.ctx.ticket.key, title: change.ctx.ticket.title, ...(change.ctx.ticket.url ? { url: change.ctx.ticket.url } : {}) } } : {}),
              ...(change.ctx.title ? { title: change.ctx.title } : {}),
              ...(change.ctx.branch ? { branch: change.ctx.branch } : {}),
              ...(change.ctx.commit ? { commit: change.ctx.commit } : {}),
              files: (change.ctx.files ?? []).map((f) => f.path).slice(0, 200),
              pages: change.plan.pages,
              notes: change.notes,
              results: changeResults,
            },
          }
        : {}),
      ...(journeys ? { journeys } : {}),
      ...(embedsSeen ? { embeds: embedsSeen } : {}),
      ...(privacy ? { privacy } : {}),
      ...(resilience ? { resilience } : {}),
      ...(flowRuns.length ? { flows: flowRuns } : {}),
      forms: {
        found: formReports.length,
        tested: formsTested.length,
        cases: formReports.reduce((n, f) => n + f.cases.length, 0),
        submitted: sendForms,
        created: formReports.reduce((n, f) => n + f.created, 0),
        reports: formReports,
      },
      logins,
      templates: new Set(pages.map((p) => p.pattern)).size,
      elementsTested,
      elementsTotal,
      verified,
      notCovered,
      fixed,
      previousScanId: hist.previousScanId,
      facts,
      ...(appNotReached ? { appNotReached } : {}),
      ...(appBrief ? { appBrief } : {}),
      ...(appMap.length ? { appMap } : {}),
      ...(placesTables.length ? { places: placesTables } : {}),
      checksRun,
      ...(tooLittleTested ? { tooLittleTested } : {}),
      ...(heldWrites ? { heldWrites } : {}),
      ...(placeNamed ? { placeNamed } : {}),
    };
    await db
      .update(schema.scans)
      .set({
        status: 'done',
        finishedAt: new Date(),
        verdict: verdict.verdict,
        verdictReasons: verdict.reasons,
        checklist: checklist as unknown as unknown[],
        scores: scores as unknown as Record<string, number>,
        coverage: coverage as unknown as Record<string, unknown>,
        progress: { stage: 'done', percent: 100, message: 'Done' },
      })
      // Still running: a scan stopped for running past its time limit stays failed.
      .where(and(eq(schema.scans.id, scanId), eq(schema.scans.status, 'running')));

    return { scanId, status: 'done', verdict, findingCount: groups.length, pagesTested: tested.length };
  } catch (e) {
    await Promise.all(sessions.map((s) => s.close().catch(() => undefined)));
    return await fail(`Scan error during ${stage}: ${(e as Error).message}`);
  } finally {
    stopWatching();
  }
}
