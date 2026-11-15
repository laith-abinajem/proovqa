// Typed client for the Proov API (same origin; Vite proxies it in development).

import type { ScanQuestion, ScanStepView } from '@proov/core';
import { tr } from './i18n.js';

export type Verdict = 'ready' | 'ready-with-risks' | 'not-ready';
export type ScanStatus = 'queued' | 'running' | 'partial' | 'done' | 'failed';
export type Severity = 'S1' | 'S2' | 'S3' | 'S4';
export type FindingType = 'bug' | 'observation' | 'suggestion' | 'needs-review';
export type CustomerStatus = 'open' | 'disputed' | 'accepted-risk' | 'wont-fix';

export interface Progress {
  stage?: string;
  percent?: number;
  message?: string;
  pagesDone?: number;
  pagesTotal?: number;
  issuesSoFar?: number;
  recent?: { url: string; depth: 'full' | 'light' | 'html'; issues: number; error?: string }[];
  active?: string[];
  pages?: { url: string; kind: string; state: 'queued' | 'testing' | 'done' | 'error'; issues: number; full: boolean; role?: string }[];
  liveShot?: string;
  liveUrl?: string;
  liveAt?: string;
  /** The checks after the page pass, in order. */
  steps?: ScanStepView[];
  /** The last time anything happened in the scan. */
  activeAt?: string;
  stopping?: 'asked' | 'time';
}

export interface ScanListItem {
  id: string;
  status: ScanStatus;
  verdict: Verdict | null;
  target: string;
  progress: Progress | null;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
  bugs: number;
  total: number;
  pagesTested: number | null;
  score: number | null;
  startedAt: string | null;
  projectId: string;
}

export interface ChecklistRow {
  key: string;
  label: string;
  blocking: boolean;
  state: 'passed' | 'failed' | 'not-testable' | 'not-applicable';
  note?: string;
}

export interface Scan {
  id: string;
  projectId: string;
  status: ScanStatus;
  target: string;
  verdict: Verdict | null;
  verdictReasons: string[] | null;
  error: string | null;
  progress: Progress | null;
  stopRequestedAt?: string | null;
  /** What the scan asked the person who started it, and their answers. */
  questions?: ScanQuestion[] | null;
  options: Record<string, unknown> | null;
  checklist: ChecklistRow[] | null;
  scores: Record<string, number | null> | null;
  coverage: Record<string, unknown> | null;
  profile: { primary?: string; profiles?: string[]; platform?: string | null; frameworks?: string[]; locales?: string[]; rtl?: boolean; signals?: Record<string, unknown> } | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
}

export interface Finding {
  id: string;
  ruleId?: string;
  severity: Severity;
  title: string;
  url: string;
  oracle: string;
  category: string;
  fixHint: string;
  type?: FindingType;
  affectedPages?: number;
  historyStatus?: 'new' | 'existing' | 'fixed' | 'regressed';
  customerStatus?: CustomerStatus;
  shotSrc?: string | null;
  /** Arabic title, the detail under it and fix hint, when the rule has them (shown in the Arabic dashboard). */
  titleAr?: string;
  detailAr?: string;
  fixHintAr?: string;
  /** Video of the page loading and scrolling, and its Playwright trace (bugs only). */
  videoSrc?: string | null;
  traceSrc?: string | null;
  steps?: string[];
  actual?: string;
  expected?: string;
  whyNotBug?: { en: string; ar: string };
  reproductions?: number;
  deterministic?: boolean;
  firstSeen?: string;
  seenInScans?: number;
  /** The issue opened for it in the site's tracker, if any. */
  issue?: { tracker: string; key: string; url: string };
}

export interface ScreenResult {
  name: string;
  width: number;
  height: number;
  group: string;
  label: string;
  ok: boolean;
  contentWidth?: number;
}

export interface PageResult {
  id?: string;
  hasEvidence?: boolean;
  url: string;
  title: string | null;
  status: 'pass' | 'issues' | 'blocked' | 'not-tested';
  depth: string;
  httpStatus: number | null;
  findings: number;
  shots: { viewport: string; src: string }[];
  metrics?: Record<string, number> | null;
  notTestedReason?: string | null;
  checkErrors?: string[] | null;
  screens?: ScreenResult[] | null;
  /** Tested logged in as this saved test account (absent = as a visitor). */
  role?: string;
  /** Compared with the same page in the previous scan. */
  visual?: {
    previousScanId: string;
    shots: { viewport: string; changedPercent: number; before: string; diff?: string }[];
    /** The page in Safari's engine or Firefox next to Chrome's picture at the same size. */
    engines?: { engine: string; viewport: string; differentPercent: number; diff?: string }[];
  };
}

/** The biggest visual change of a page since the previous scan, in percent (null: not compared). */
export const pageChange = (p: PageResult): number | null => (p.visual?.shots.length ? Math.max(...p.visual.shots.map((s) => s.changedPercent)) : null);

export interface ScanDetail {
  scan: Scan;
  findings: Finding[];
  pages: PageResult[];
  fixed: { title: string }[];
  securityHidden: number;
  todos: { key: string; en: string; ar: string }[];
  /** The change this scan tested, when it was asked to (summary, ticket, diff), and its checks. */
  change: ChangeTest | null;
  /** The main journeys walked across pages (money tour, the app behind a login). */
  journeys: Journeys | null;
  history: { id: string; verdict: Verdict | null; score: number | null; createdAt: string }[];
  /** The site's issue tracker (GitHub, Jira, Linear), if connected. */
  tracker: Tracker | null;
}

/** One check of a tested change: what proves it works, and how the run went. */
export interface ChangeCheck {
  name: string;
  verify: string;
  startUrl: string;
  role?: string;
  outcome: 'passed' | 'failed' | 'not-verified';
  steps: string[];
  reason?: string;
  shotSrc?: string | null;
  /** What the site's owner answered when Proov asked, used in this try. */
  owner?: { ask: string; answer: string }[];
}

export interface Journeys {
  results: ChangeCheck[];
  notes: string[];
}

export interface ChangeTest {
  summary?: string;
  ticket?: { key: string; title: string; url?: string };
  title?: string;
  branch?: string;
  commit?: string;
  files: number;
  pages: string[];
  notes: string[];
  results: ChangeCheck[];
}

export interface Evidence {
  console: { at: number; type: string; text: string }[];
  network: { at: number; url: string; method: string; type: string; status: number; ms: number | null; failure?: string }[];
}

export type SiteFinding = Finding & { scanId: string; site: string; scannedAt: string };

export interface Health {
  ok: boolean;
  trust: boolean;
  ai: boolean;
  storage: string;
}

export interface Project {
  id: string;
  name: string;
  origin: string | null;
  verified: boolean;
  lastScan: { id: string; verdict: Verdict | null; status: ScanStatus; createdAt: string } | null;
  logins: { role: string; lastOk: boolean | null }[];
  /** The place the last finished scan chose by itself for a login that names none: it sent no test data there. */
  heldPlace: { role: string; chose: string } | null;
  access: { bypassHeader: boolean; stagingPassword: boolean };
  /** "GitHub · acme/shop" when an issue tracker is connected. */
  tracker: string | null;
}

/** A recorded flow (packages/replay) and its last replay. */
export interface FlowStep {
  kind: 'goto' | 'click' | 'fill' | 'select' | 'press' | 'expect-text' | 'expect-url';
  [k: string]: unknown;
}
export interface FlowRun {
  outcome: 'passed' | 'failed' | 'stopped';
  at?: number;
  message?: string;
  steps: { step: string; ok: boolean; note?: string }[];
  ranAt: string;
  /** Data URL of the page when the replay ended (only right after "Run now"). */
  shot?: string;
}
export interface SavedFlow {
  id: string;
  projectId: string;
  name: string;
  role?: string;
  startUrl: string;
  steps: FlowStep[];
  lastResult: FlowRun | null;
  createdAt: string;
}
export interface RecorderState {
  id?: string;
  url: string;
  width: number;
  height: number;
  steps: FlowStep[];
  summary: string[];
  message?: string;
  options?: { value: string; label: string }[];
}
export type RecorderAction =
  | { kind: 'click'; x: number; y: number }
  | { kind: 'type'; text: string }
  | { kind: 'press'; key: 'Enter' | 'Tab' | 'Escape' }
  | { kind: 'choose'; value: string }
  | { kind: 'goto'; url: string }
  | { kind: 'expect'; text: string }
  | { kind: 'undo'; index?: number };

export interface Tracker {
  kind: 'github' | 'gitlab' | 'jira' | 'linear';
  label: string;
}
/** Test a ticket when it reaches the team's "ready to test" status or label (the tracker's webhook). */
export interface TicketTrigger {
  enabled: boolean;
  status: string | null;
  label: string | null;
  testUrl: string;
  envType: 'production' | 'test';
  commentBack: boolean;
  pullRequests: boolean;
}
export const TRACKER_NAME: Record<Tracker['kind'], string> = { github: 'GitHub', gitlab: 'GitLab', jira: 'Jira', linear: 'Linear' };

export interface SentIssue {
  tracker: string;
  key: string;
  url: string;
  existing: boolean;
  /** The team had closed it and Proov still finds the problem: reopened (GitHub) or commented on. */
  followUp?: 'reopened' | 'commented';
}

/** How Proov reaches a protected site: firewall bypass header and staging password. */
export interface SiteAccess {
  bypass: { header: string; value: string } | null;
  basicAuth: { username: string } | null;
  apiToken: boolean;
  testPhone: boolean;
  readable: boolean;
}

/** A saved test login of a site. The password never comes back from the API. */
export interface SiteLogin {
  entryChoice?: string | null;
  id: string;
  role: string;
  loginUrl: string;
  username: string;
  lastUsedAt: string | null;
  lastOk: boolean | null;
  lastMessage: string | null;
  deleteAfter: string | null;
  createdAt: string;
  updatedAt: string;
  /** Two-step login: the authenticator setup key is saved. */
  authenticator: boolean;
  /** Sign-in codes or links come by email to the login's Proov inbox address. */
  emailLogin: boolean;
  /** The login's Proov inbox address (when this server has a test inbox). */
  inboxAddress?: string;
  /** 'password' (Proov logs in) or 'session' (a pasted signed-in session). */
  kind: 'password' | 'session';
  /** When a pasted session stops working, if known. */
  sessionExpiresAt: string | null;
  passwordReadable?: boolean;
}

/** What a site's app is for: Proov's reading of it, or its owner's own words, which Proov never writes over. */
export interface AppBrief {
  purpose: string;
  kinds: string[];
  things: string[];
  flows: string[];
  by: 'proov' | 'owner';
  at: string;
}

export interface LoginCoverage {
  role: string;
  ok: boolean;
  message: string;
  landingUrl?: string;
  pages: number;
  skippedLinks: number;
  relogins: number;
  /** Whether Proov got past choosers and popups into the app itself, when it looked. */
  entered?: boolean;
  /** What the app is for, in one sentence, as Proov understood it once inside. */
  app?: string;
}

export interface LoginTest {
  ok: boolean;
  message: string;
  landingUrl: string;
  ms: number;
  shotSrc: string | null;
}

export interface Monitor {
  id: string;
  target: string;
  intervalHours: number;
  notifyEmail: string | null;
  slackWebhook: string | null;
  teamsWebhook: string | null;
  onlyChanges: boolean;
  enabled: boolean;
  nextRunAt: string;
  lastRunAt: string | null;
  lastScan: { id: string; status: ScanStatus; verdict: Verdict | null; finishedAt: string | null } | null;
}

export interface Pattern {
  ruleId: string;
  category: string;
  severity: Severity;
  title: string;
  sitesSeen: number;
  occurrences: number;
  approved: number;
  rejected: number;
}

/** A bug the team found that a scan did not report ("Proov missed this"). */
export interface MissedReport {
  id: string;
  description: string;
  pageUrl: string | null;
  createdAt: string;
  scanId: string | null;
  site: string | null;
}

/** A lesson Proov learned from scans, anonymous and shared by every customer. */
export interface LearnedLesson {
  id: string;
  status: 'accepted' | 'pending';
  seen: number;
  title: string;
  area: string;
  severity: string;
  symptom: string;
  how: string;
  proov: string;
}
/** Every lesson, kept or still unsure (status "pending"); only founders may read them. */
export interface LearnedLessons {
  lessons: LearnedLesson[];
}

export interface PlanPreview {
  ok: boolean;
  reason?: string;
  startUrl?: string;
  discoveredTotal: number;
  capped: boolean;
  skippedByRobots: number;
  templates: number;
  profile?: { primary: string; profiles: string[]; platform: string | null; locales: string[] };
  pages: { url: string; title: string | null; status: number; pattern: string; critical: boolean; pass: 'full' | 'light' | 'not-testable' }[];
  estimateSeconds: number;
  /** This address has no pages and its API answers: the scan tests that. */
  apiOnly?: boolean;
  /** Saved test logins the scan will also use (with the time they add, in seconds). */
  logins?: { roles: string[]; extraSeconds: number };
}

export interface ShareLink {
  id: string;
  mode: string;
  lang: string;
  expiresAt: string;
  revokedAt: string | null;
  views: number;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { ...(init.body ? { 'content-type': 'application/json' } : {}), ...(init.headers as Record<string, string> | undefined) },
  });
  const text = await res.text();
  let body: unknown = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    /* plain text */
  }
  // Signed out (or the session ended): the app shows the sign-in screen.
  if (res.status === 401 && !path.startsWith('/api/auth/')) window.dispatchEvent(new Event(SIGNED_OUT));
  if (!res.ok) throw new ApiError((body as { error?: string } | null)?.error ?? res.statusText, res.status);
  return body as T;
}

/** Fired when the API answers 401: the session is gone. */
export const SIGNED_OUT = 'proov:signed-out';

/** An API key as listed (the key itself is shown once, when made). */
export interface ApiKey {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt?: string | null;
  revokedAt?: string | null;
}

/** Who is signed in (GET /api/auth/me). */
export type Role = 'owner' | 'admin' | 'member' | 'viewer';

export interface Me {
  user: { id: string; email: string; name: string | null; twoStep: boolean };
  org: { id: string; name: string; plan: string };
  role: Role;
  /** Every organization the person belongs to (switch with api.switchOrg). */
  orgs: { id: string; name: string; role: Role }[];
  /** One of Proov's founders (FOUNDER_EMAILS): the only people who see the Learning page. */
  founder: boolean;
}

/** One of the person's open sessions (GET /api/auth/sessions). */
export interface SessionView {
  id: string;
  device: string;
  ip: string | null;
  org: string;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
}

export interface TeamView {
  members: { userId: string; email: string; name: string | null; role: Role; joinedAt: string }[];
  invites: { id: string; email: string; role: Role; expiresAt: string; createdAt: string }[];
}

export interface InviteInfo {
  org: string;
  email: string;
  role: Role;
  /** The invited address already has a Proov account (sign in, then accept). */
  account: boolean;
}

/** A plan and what it allows a month (packages/core/src/plans.ts; null = no limit). */
export interface Plan {
  id: string;
  name: string;
  nameAr: string;
  priceUsd: number | null;
  scansPerMonth: number | null;
  pagesPerScan: number | null;
  monitors: number | null;
  aiUsdPerMonth: number | null;
}

/** This month's use against the organization's plan (GET /api/usage). */
export interface Usage {
  plan: Plan;
  periodStart: string;
  periodEnd: string;
  scans: number;
  monitors: number;
  aiUsd: number;
}

const json = (method: string, body?: unknown): RequestInit => ({ method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

/** One form and what each test case did (scan coverage.forms.reports). */
export interface FormReport {
  pageUrl: string;
  role?: string;
  kind: 'search' | 'login' | 'account' | 'payment' | 'newsletter' | 'data';
  submitLabel: string;
  openedWith?: string;
  fields: { label: string; type: string; required: boolean }[];
  tested: boolean;
  note?: string;
  noteAr?: string;
  cases: { name: string; nameAr?: string; entered: string; expected: 'stopped' | 'accepted'; result: 'ok' | 'bug' | 'review'; detail: string; detailAr?: string; sent: boolean; status?: number; ms: number; shotKey?: string }[];
  shotKey?: string;
  created: number;
  records?: CreatedRecord[];
  /** Several users saving at once: the answers in a row, at the same moment (per round), and to a double click. */
  together?: { sessions: number; inARow: (number | null)[]; atOnce: (number | null)[][]; doubleClick: number[] };
  /** The rate-limit probe of a login or password-reset form. */
  rateLimit?: { kind: 'login' | 'reset'; attempts: number; seconds: number; statuses: (number | null)[]; protection: string | null };
  /** The form on a phone: the on-screen keyboard, and the correct entry (never sent). */
  phone?: { result: 'ok' | 'problem' | 'not-found'; detail?: string };
}

/** Phones, by touch (scan coverage.phone). */
export interface PhoneCoverage {
  pages: number;
  /** Per page: the menu shown as it is, behind a button that works, a problem, or no menu to compare. */
  menu: string[];
  sliders: { tested: number; autoplay: number };
  forms?: { checked: number; problems: number; notFound: number };
  flows?: { replayed: number; failed: number };
  logins?: { role: string; ok: boolean }[];
}
/** A test record a form created, and what cleanup did with it. */
export interface CreatedRecord {
  case: string;
  method: string;
  url: string;
  status: number;
  resource?: string;
  marker: string[];
  cleanup?: { result: 'deleted' | 'gone' | 'kept' | 'failed'; detail: string; at: string };
}
export interface CleanupSummary {
  at: string;
  deleted: number;
  gone: number;
  kept: number;
  failed: number;
}
export interface FormsCoverage {
  found: number;
  tested: number;
  cases: number;
  submitted: boolean;
  created: number;
  reports: FormReport[];
  cleanup?: CleanupSummary;
}

/** One API endpoint the pages called (scan coverage.api.endpoints). */
export interface ApiEndpoint {
  key: string;
  method: string;
  host: string;
  path: string;
  query: string[];
  calls: number;
  statuses: Record<string, number>;
  p50: number | null;
  p95: number | null;
  pages: string[];
  roles: string[];
  contentType: string;
  shape: Record<string, string>;
  sample: string;
  withCookies: boolean;
}
export interface ApiCoverage {
  calls: number;
  endpoints: ApiEndpoint[];
  /** The site's API description (verified sites): where it was found, its documented reads and how many were called. */
  spec?: { url: string; operations: number; checked: number; skipped: { path: string; reason: string }[] };
}

/** Many users at once (scan coverage.concurrency). */
export interface ConcurrencyReport {
  sessions: number;
  rounds: number;
  requests: number;
  rps: number;
  durationMs: number;
  stopped?: string;
  logins: { role: string; mode: 'parallel' | 'shared'; attempted: number; ok: number; p50: number | null; p95: number | null; stillLoggedIn: number }[];
  targets: {
    kind: 'page' | 'api';
    url: string;
    role?: string;
    label: string;
    base: { status: number; ms: number };
    /** loggedOut: requests that got the login page or 401 / 403 — the session had ended. */
    load: { requests: number; ok: number; errors: Record<string, number>; p50: number | null; p95: number | null; loggedOut?: number };
  }[];
}

export type Engine = 'webkit' | 'firefox';
export const ENGINE_LABEL: Record<Engine, string> = { webkit: 'Safari', firefox: 'Firefox' };

export interface ScanRequest {
  target: string;
  maxPages: number;
  /** Only the given address: as a visitor and with each test login. */
  onlyPage?: boolean;
  maxFullPages: number;
  lightBrowser: boolean;
  envType: 'production' | 'test';
  /** false = visitor-only, even when the site has saved test logins. */
  logins?: boolean;
  /** Also check the key pages in Safari's engine (WebKit) and Firefox. */
  engines?: Engine[];
  /** Let correct form entries reach the server (creates test records). */
  submitForms?: boolean;
  /** Many users at once: sessions per account (and for visitors). */
  concurrency?: { sessions: number };
  writeTogether?: boolean;
  rateLimits?: boolean;
  /** Test a change: what it should now do, and the ticket (key or link) it comes from. */
  change?: { summary?: string; ticket?: string };
}

export const api = {
  me: () => request<Me>('/api/auth/me'),
  team: () => request<TeamView>('/api/team'),
  sessions: () => request<SessionView[]>('/api/auth/sessions'),
  endSession: (id: string) => request<{ ok: true }>(`/api/auth/sessions/${id}`, json('DELETE')),
  endOtherSessions: () => request<{ ok: true; ended: number }>('/api/auth/sessions/end-others', json('POST', {})),
  invite: (email: string, role: Role) => request<TeamView['invites'][number]>('/api/team/invites', json('POST', { email, role })),
  cancelInvite: (id: string) => request<{ ok: true }>(`/api/team/invites/${id}`, json('DELETE')),
  setRole: (userId: string, role: Role) => request<{ ok: true }>(`/api/team/members/${userId}`, json('PATCH', { role })),
  removeMember: (userId: string) => request<{ ok: true }>(`/api/team/members/${userId}`, json('DELETE')),
  inviteInfo: (token: string) => request<InviteInfo>(`/api/auth/invite?token=${encodeURIComponent(token)}`),
  joinWithInvite: (token: string, password: string) => request<{ ok: true }>('/api/auth/join', json('POST', { token, password })),
  acceptInvite: (token: string) => request<{ ok: true; org: string }>('/api/auth/accept', json('POST', { token })),
  switchOrg: (orgId: string) => request<{ ok: true }>('/api/auth/switch', json('POST', { orgId })),
  leave: () => request<{ ok: true }>('/api/auth/leave', json('POST', {})),
  usage: () => request<Usage>('/api/usage'),
  plans: () => request<Plan[]>('/api/plans'),
  keys: () => request<ApiKey[]>('/api/keys'),
  createKey: (name: string) => request<ApiKey & { key: string }>('/api/keys', json('POST', { name })),
  revokeKey: (id: string) => request<{ ok: true }>(`/api/keys/${id}`, json('DELETE')),
  /** `next: 'two-step'`: the password is right, and `ticket` waits for the authenticator code. */
  signIn: (email: string, password: string) => request<{ ok: true } | { ok: false; next: 'two-step'; ticket: string }>('/api/auth/signin', json('POST', { email, password })),
  twoStepVerify: (ticket: string, code: string) => request<{ ok: true }>('/api/auth/two-step/verify', json('POST', { ticket, code })),
  twoStepSetup: () => request<{ secret: string; uri: string }>('/api/auth/two-step/setup', json('POST', {})),
  twoStepEnable: (code: string) => request<{ recoveryCodes: string[] }>('/api/auth/two-step/enable', json('POST', { code })),
  twoStepDisable: (code: string) => request<{ ok: true }>('/api/auth/two-step/disable', json('POST', { code })),
  signUp: (b: { email: string; name?: string; company?: string }) => request<{ ok: true; next: 'verify' }>('/api/auth/signup', json('POST', b)),
  confirmEmail: (token: string, password: string) => request<{ ok: true }>('/api/auth/verify', json('POST', { token, password })),
  signOut: () => request<{ ok: true }>('/api/auth/signout', json('POST', {})),
  forgot: (email: string) => request<{ ok: true }>('/api/auth/forgot', json('POST', { email })),
  resetPassword: (token: string, password: string) => request<{ ok: true }>('/api/auth/reset', json('POST', { token, password })),
  health: () => request<Health>('/api/health'),
  scans: () => request<ScanListItem[]>('/api/scans'),
  scan: (id: string) => request<ScanDetail>(`/api/scans/${id}`),
  startScan: (b: ScanRequest) => request<{ scanId: string; note?: string }>('/api/scans', json('POST', b)),
  preview: (b: Omit<ScanRequest, 'envType'>) => request<PlanPreview>('/api/preview', json('POST', b)),
  setFindingStatus: (id: string, customerStatus: CustomerStatus) =>
    request<{ ok: boolean; verdict: Verdict; reasons: string[] }>(`/api/findings/${id}`, json('PATCH', { customerStatus })),
  fixPrompt: (id: string) => request<string>(`/api/findings/${id}/fix-prompt`),
  issueMarkdown: (id: string) => request<string>(`/api/findings/${id}/issue.md`),
  allFixPrompts: (scanId: string) => request<string>(`/api/scans/${scanId}/fix-prompts.md`),
  shares: (scanId: string) => request<ShareLink[]>(`/api/scans/${scanId}/shares`),
  createShare: (scanId: string, b: { mode: string; lang: string; days: number }) =>
    request<{ id: string; url: string; expiresAt: string }>(`/api/scans/${scanId}/share`, json('POST', b)),
  revokeShare: (id: string) => request<{ ok: boolean }>(`/api/shares/${id}`, json('DELETE')),
  projects: () => request<Project[]>('/api/projects'),
  verification: (projectId: string) =>
    request<{ host: string; token: string; verifiedAt: string | null; methods: { meta: string; file: string; dns: string } }>(`/api/projects/${projectId}/verification`),
  verify: (projectId: string, method: 'meta' | 'file' | 'dns') => request<{ ok: boolean; detail: string }>(`/api/projects/${projectId}/verify`, json('POST', { method })),
  logins: (projectId: string) => request<{ logins: SiteLogin[]; blocked: string | null; keepDays: number[]; inbox: { domain: string } | null }>(`/api/projects/${projectId}/logins`),
  saveLogin: (projectId: string, b: { role: string; loginUrl: string; username: string; password?: string; totp?: string | null; emailLogin?: boolean; entryChoice?: string | null; kind?: 'password' | 'session'; session?: string; keepDays?: number | null }) =>
    request<SiteLogin>(`/api/projects/${projectId}/logins`, json('POST', b)),
  deleteLogin: (projectId: string, loginId: string) => request<{ ok: boolean }>(`/api/projects/${projectId}/logins/${loginId}`, json('DELETE')),
  loginCheck: (target: string) => request<{ loginWall: boolean; loginUrl?: string }>('/api/sites/login-check', json('POST', { target })),
  ensureSite: (target: string) => request<{ id: string; origin: string }>('/api/sites', json('POST', { target })),
  tracker: (projectId: string) => request<{ tracker: Tracker | null }>(`/api/projects/${projectId}/tracker`),
  connectTracker: (projectId: string, b: Record<string, string>) => request<{ tracker: Tracker }>(`/api/projects/${projectId}/tracker`, json('PUT', b)),
  disconnectTracker: (projectId: string) => request<{ ok: boolean }>(`/api/projects/${projectId}/tracker`, json('DELETE')),
  ticketTrigger: (projectId: string) => request<{ trigger: TicketTrigger | null }>(`/api/projects/${projectId}/ticket-trigger`),
  saveTicketTrigger: (projectId: string, b: Partial<TicketTrigger>) => request<{ trigger: TicketTrigger; hookUrl?: string }>(`/api/projects/${projectId}/ticket-trigger`, json('PUT', b)),
  newTicketHook: (projectId: string) => request<{ hookUrl: string }>(`/api/projects/${projectId}/ticket-trigger/secret`, json('POST')),
  removeTicketTrigger: (projectId: string) => request<{ ok: boolean }>(`/api/projects/${projectId}/ticket-trigger`, json('DELETE')),
  sendIssue: (findingId: string) => request<SentIssue>(`/api/findings/${findingId}/issue`, json('POST')),
  flows: (projectId: string) => request<SavedFlow[]>(`/api/projects/${projectId}/flows`),
  startRecorder: (projectId: string, role?: string) => request<RecorderState & { id: string }>(`/api/projects/${projectId}/recorder`, json('POST', role ? { role } : {})),
  recorderAction: (sid: string, action: RecorderAction) => request<RecorderState>(`/api/recorder/${sid}/action`, json('POST', action)),
  saveRecorder: (sid: string, name: string) => request<SavedFlow>(`/api/recorder/${sid}/save`, json('POST', { name })),
  stopRecorder: (sid: string) => request<{ ok: boolean }>(`/api/recorder/${sid}`, { method: 'DELETE' }),
  runFlow: (id: string) => request<FlowRun>(`/api/flows/${id}/run`, json('POST')),
  deleteFlow: (id: string) => request<{ ok: boolean }>(`/api/flows/${id}`, { method: 'DELETE' }),
  answerScan: (scanId: string, body: { answers?: { id: string; answer: string }[]; skip?: true }) => request<{ questions: ScanQuestion[] }>(`/api/scans/${scanId}/answers`, json('POST', body)),
  stopScan: (scanId: string) => request<{ result: 'stopped' | 'stopping' | 'finished' }>(`/api/scans/${scanId}/stop`, json('POST')),
  cleanupScan: (scanId: string) => request<{ summary: CleanupSummary; reports: FormReport[] }>(`/api/scans/${scanId}/cleanup`, json('POST')),
  access: (projectId: string) => request<SiteAccess>(`/api/projects/${projectId}/access`),
  rotateBypass: (projectId: string) => request<{ header: string; value: string }>(`/api/projects/${projectId}/access/bypass`, json('POST')),
  removeBypass: (projectId: string) => request<{ ok: boolean }>(`/api/projects/${projectId}/access/bypass`, json('DELETE')),
  setStagingPassword: (projectId: string, b: { username: string; password: string }) => request<{ ok: boolean }>(`/api/projects/${projectId}/access/basic-auth`, json('PUT', b)),
  setApiToken: (projectId: string, token: string) => request<{ ok: boolean }>(`/api/projects/${projectId}/access/api-token`, json('PUT', { token })),
  removeApiToken: (projectId: string) => request<{ ok: boolean }>(`/api/projects/${projectId}/access/api-token`, json('DELETE')),
  setTestPhone: (projectId: string, phone: string) => request<{ ok: boolean }>(`/api/projects/${projectId}/access/test-phone`, json('PUT', { phone })),
  removeTestPhone: (projectId: string) => request<{ ok: boolean }>(`/api/projects/${projectId}/access/test-phone`, json('DELETE')),
  appBrief: (projectId: string) => request<{ brief: AppBrief | null }>(`/api/projects/${projectId}/app-brief`),
  setAppBrief: (projectId: string, b: { purpose: string; kinds: string[]; things: string[]; flows: string[] }) => request<{ brief: AppBrief }>(`/api/projects/${projectId}/app-brief`, json('PUT', b)),
  clearAppBrief: (projectId: string) => request<{ ok: boolean }>(`/api/projects/${projectId}/app-brief`, json('DELETE')),
  removeStagingPassword: (projectId: string) => request<{ ok: boolean }>(`/api/projects/${projectId}/access/basic-auth`, json('DELETE')),
  testLogin: (projectId: string, loginId: string) => request<LoginTest>(`/api/projects/${projectId}/logins/${loginId}/test`, json('POST')),
  monitors: () => request<Monitor[]>('/api/monitors'),
  createMonitor: (b: Record<string, unknown>) => request<Monitor>('/api/monitors', json('POST', b)),
  updateMonitor: (id: string, b: Record<string, unknown>) => request<Monitor>(`/api/monitors/${id}`, json('PATCH', b)),
  deleteMonitor: (id: string) => request<{ ok: boolean }>(`/api/monitors/${id}`, json('DELETE')),
  runMonitor: (id: string) => request<{ queued: boolean; scanId: string | null }>(`/api/monitors/${id}/run`, json('POST')),
  testAlert: (id: string) => request<Record<string, string>>(`/api/monitors/${id}/test-alert`, json('POST')),
  patterns: () => request<Pattern[]>('/api/patterns'),
  missed: () => request<MissedReport[]>('/api/missed'),
  reportMissed: (scanId: string, description: string, pageUrl: string) => request<{ id: string }>(`/api/scans/${scanId}/missed`, json('POST', { description, ...(pageUrl ? { pageUrl } : {}) })),
  deleteMissed: (id: string) => request<{ ok: true }>(`/api/missed/${id}`, json('DELETE')),
  lessons: () => request<LearnedLessons>('/api/lessons'),
  settleLesson: (id: string, status: 'accepted' | 'rejected') => request<{ ok: true }>(`/api/lessons/${id}`, json('POST', { status })),
  issues: () => request<SiteFinding[]>('/api/issues'),
  evidence: (pageResultId: string) => request<Evidence>(`/api/page-results/${pageResultId}/evidence`),
};

/** Effort presets — the same numbers as PRESETS in packages/client. */
// Labels and notes are getters, so they follow the dashboard's language when read.
export const PRESETS = {
  page: {
    maxPages: 1,
    maxFullPages: 2,
    lightBrowser: false,
    engines: [] as Engine[],
    onlyPage: true,
    get label() {
      return tr('This page', 'هذه الصفحة');
    },
    get note() {
      return tr('only the address you typed · ~1 min', 'العنوان الذي كتبته فقط · ~1 د');
    },
  },
  quick: {
    maxPages: 10,
    maxFullPages: 3,
    lightBrowser: false,
    engines: [] as Engine[],
    get label() {
      return tr('Quick', 'سريع');
    },
    get note() {
      return tr('≈10 pages · ~2 min', '≈10 صفحات · ~2 د');
    },
  },
  standard: {
    maxPages: 40,
    maxFullPages: 10,
    lightBrowser: true,
    engines: [] as Engine[],
    get label() {
      return tr('Standard', 'قياسي');
    },
    get note() {
      return tr('≈40 pages · ~3 min', '≈40 صفحة · ~3 د');
    },
  },
  deep: {
    maxPages: 150,
    maxFullPages: 30,
    lightBrowser: true,
    engines: ['webkit', 'firefox'] as Engine[],
    get label() {
      return tr('Deep', 'معمّق');
    },
    get note() {
      return tr('≈150 pages · ~12 min · also in Safari and Firefox', '≈150 صفحة · ~12 د · وأيضًا في سفاري وفايرفوكس');
    },
  },
} as const;
export type PresetName = keyof typeof PRESETS;
