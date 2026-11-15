// Postgres schema (Drizzle). Core tables for Phases 0–2 of the scan pipeline.
// Enum values are duplicated here as literal tuples so `drizzle-kit generate` can bundle this
// file with no workspace-import resolution. `schema.test.ts` asserts these match @proov/core
// exactly, so the DB and the domain model can never drift apart.
// Later-phase tables (charters, flows, patterns, billing…) are added as their phase arrives.

import type { ScanQuestion } from '@proov/core';
import { relations, sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const environmentType = pgEnum('environment_type', ['production', 'test']);
export const severity = pgEnum('severity', ['S1', 'S2', 'S3', 'S4']);
export const category = pgEnum('category', [
  'functional', 'visual', 'accessibility', 'performance', 'security',
  'seo', 'content', 'rtl-i18n', 'responsive', 'api', 'compromise', 'privacy',
]);
export const oracle = pgEnum('oracle', [
  'standards', 'claims', 'product', 'history', 'purpose',
  'explainability', 'world', 'familiarity', 'image', 'comparable', 'users-desires',
]);
export const findingType = pgEnum('finding_type', ['bug', 'observation', 'suggestion', 'needs-review']);
export const confidence = pgEnum('confidence', ['high', 'medium', 'low']);
export const findingOwner = pgEnum('finding_owner', ['site', 'platform', 'third-party']);
export const historyStatus = pgEnum('history_status', ['new', 'existing', 'fixed', 'regressed']);
export const customerStatus = pgEnum('customer_status', ['open', 'disputed', 'accepted-risk', 'wont-fix']);
export const verdict = pgEnum('verdict', ['ready', 'ready-with-risks', 'not-ready']);
export const checkState = pgEnum('check_state', ['passed', 'failed', 'not-testable', 'not-applicable']);

export const scanType = pgEnum('scan_type', ['quick', 'audit', 'feature', 'monitor', 'ci']);
export const scanStatus = pgEnum('scan_status', ['queued', 'running', 'partial', 'done', 'failed']);
export const verificationMethod = pgEnum('verification_method', ['dns', 'meta', 'file', 'platform-app', 'delegated']);
export const gatekeeperVerdict = pgEnum('gatekeeper_verdict', ['safe', 'unsafe', 'blocked']);
export const pageDepth = pgEnum('page_depth', ['light', 'full', 'via-template']);
export const pageStatus = pgEnum('page_status', ['pass', 'issues', 'blocked', 'not-tested']);
export const orgRole = pgEnum('org_role', ['owner', 'admin', 'member', 'viewer']);

const pk = () => uuid('id').primaryKey().defaultRandom();
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

// ---- tenancy ----
export const organizations = pgTable('organizations', {
  id: pk(),
  name: text('name').notNull(),
  region: text('region').notNull().default('fra1'),
  plan: text('plan').notNull().default('free'),
  reportLocale: text('report_locale').notNull().default('en'), // report language per org
  concurrencyLimit: integer('concurrency_limit').notNull().default(2),
  aiOff: boolean('ai_off').notNull().default(false), // contract mode: no model calls
  createdAt: createdAt(),
});

export const users = pgTable('users', {
  id: pk(),
  email: text('email').notNull().unique(),
  name: text('name'),
  emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
  /** scrypt$N$r$p$salt$hash (apps/api/src/auth.ts); null until the person sets one. */
  passwordHash: text('password_hash'),
  /** Two-step sign-in with an authenticator app: the secret, sealed with VAULT_KEY (the user's id
   *  as its owner); the one being set up until its first code is confirmed; when it was turned on;
   *  the last 30-second step used (a code is never accepted twice); recovery codes as SHA-256. */
  totpSecret: jsonb('totp_secret'),
  totpPending: jsonb('totp_pending'),
  totpEnabledAt: timestamp('totp_enabled_at', { withTimezone: true }),
  totpLastStep: integer('totp_last_step'),
  recoveryCodes: jsonb('recovery_codes').$type<string[]>(),
  createdAt: createdAt(),
});

// ---- Proov's own sign-in (apps/api/src/auth.ts) ----
/** A signed-in browser: the cookie holds a random token, the table only its SHA-256. */
export const sessions = pgTable(
  'sessions',
  {
    id: pk(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    /** The browser and address it was started from, for the person's list of open sessions. */
    userAgent: text('user_agent'),
    ip: text('ip'),
    createdAt: createdAt(),
  },
  (t) => ({ byUser: index('sessions_user').on(t.userId) }),
);

/** One-time links sent by email: verify the address, or set a new password. */
export const emailTokens = pgTable('email_tokens', {
  id: pk(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  purpose: text('purpose').notNull(), // 'verify' | 'reset' | 'two-step' (a sign-in waiting for its code)
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: createdAt(),
});

/** Keys for the CLI, CI and MCP: shown once when made, stored only as a SHA-256, revocable. */
export const apiKeys = pgTable(
  'api_keys',
  {
    id: pk(),
    orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** The first characters of the key, to recognise it in the list ("proov_3Fk9…"). */
    prefix: text('prefix').notNull(),
    keyHash: text('key_hash').notNull().unique(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => ({ byOrg: index('api_keys_org').on(t.orgId) }),
);

/** An invitation to join an organization, sent by email; only the link's SHA-256 is stored. It
 *  works once, for the address it was sent to, until it expires or is cancelled. */
export const invites = pgTable(
  'invites',
  {
    id: pk(),
    orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    role: orgRole('role').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    invitedBy: uuid('invited_by').references(() => users.id, { onDelete: 'set null' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => ({ byOrg: index('invites_org').on(t.orgId) }),
);

/** What an organization used in a month (packages/core/src/plans.ts periodStart): the ledger the
 *  plan's limits are checked against. Each scan start and each model call's cost is counted
 *  here with one conditional UPDATE, so two at once can never both take the last of a limit. */
export const orgUsage = pgTable(
  'org_usage',
  {
    orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
    periodStart: timestamp('period_start', { withTimezone: true }).notNull(),
    scans: integer('scans').notNull().default(0),
    /** AI spend in millionths of a dollar: reserved before a model call, settled after it. */
    aiMicroUsd: bigint('ai_micro_usd', { mode: 'number' }).notNull().default(0),
    aiCalls: integer('ai_calls').notNull().default(0),
    /** When the owner was told 80% of the AI allowance is used (once a month). */
    aiWarnedAt: timestamp('ai_warned_at', { withTimezone: true }),
  },
  (t) => ({ pk: primaryKey({ columns: [t.orgId, t.periodStart] }) }),
);

/** Wrong passwords per email address (known or not, so the answer never says which): after
 *  five, sign-in is refused until `lockedUntil`. */
export const signInLimits = pgTable('sign_in_limits', {
  key: text('key').primaryKey(),
  failures: integer('failures').notNull().default(0),
  lockedUntil: timestamp('locked_until', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const memberships = pgTable(
  'memberships',
  {
    id: pk(),
    orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    role: orgRole('role').notNull().default('member'),
    createdAt: createdAt(),
  },
  (t) => ({ uniq: uniqueIndex('membership_org_user').on(t.orgId, t.userId) }),
);

// ---- projects & environments ----
export const projects = pgTable(
  'projects',
  {
    id: pk(),
    orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** Normalised origin (https://host) or file path — used to reuse the project across scans. */
    origin: text('origin'),
    baseUrls: jsonb('base_urls').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    allowedHosts: jsonb('allowed_hosts').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    localeConfig: jsonb('locale_config').$type<Record<string, unknown>>(), // locales, weekend, currency…
    /** What the app is for, as Proov understood it from what it showed, or as its owner corrected it (`by: 'owner'`,
     *  which Proov never writes over). */
    appBrief: jsonb('app_brief').$type<{ purpose: string; kinds: string[]; things: string[]; flows: string[]; by: 'proov' | 'owner'; at: string; basis?: string }>(),
    region: text('region').notNull().default('fra1'),
    createdAt: createdAt(),
  },
  // One site per address in each organization (two customers may test the same site).
  (t) => ({ byOrgOrigin: uniqueIndex('projects_org_origin').on(t.orgId, t.origin), byOrigin: index('projects_origin').on(t.origin) }),
);

export const domainVerifications = pgTable('domain_verifications', {
  id: pk(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
  host: text('host').notNull(),
  method: verificationMethod('method').notNull(),
  token: text('token').notNull(),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  lastCheckedAt: timestamp('last_checked_at', { withTimezone: true }),
  lastResult: boolean('last_result'),
  createdAt: createdAt(),
});

export const environments = pgTable(
  'environments',
  {
    id: pk(),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    type: environmentType('type').notNull(),
    baseUrl: text('base_url').notNull(),
    headers: jsonb('headers').$type<Record<string, string>>(),
    bypassHeader: text('bypass_header'), // per-project WAF skip header
    safeMode: jsonb('safe_mode').$type<Record<string, unknown>>(),
    denylist: jsonb('denylist').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    mutationCaps: jsonb('mutation_caps').$type<Record<string, number>>(),
    attestedProdByUser: uuid('attested_prod_by_user').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => ({ byProjectType: uniqueIndex('environments_project_type').on(t.projectId, t.type) }),
);

// ---- site logins (test accounts the customer gives us, one per role) ----
// The password is stored only as a sealed secret (envelope encryption, @proov/auth-kit vault);
// it is opened inside the scan worker and never returned by the API, logged or reported.
export const siteLogins = pgTable(
  'site_logins',
  {
    id: pk(),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    /** What the account is, in the customer's words: "customer", "admin", "staff". */
    role: text('role').notNull(),
    loginUrl: text('login_url').notNull(),
    username: text('username').notNull(),
    secret: jsonb('secret').$type<{ v: 1; kid: string; dek: string; data: string }>().notNull(),
    /** Sealed authenticator-app setup key (TOTP), for accounts with two-step login. */
    totp: jsonb('totp').$type<{ v: 1; kid: string; dek: string; data: string }>(),
    /** The site sends sign-in codes or links by email, to this login's Proov inbox address. */
    emailLogin: boolean('email_login').notNull().default(false),
    /** After signing in, the workspace, organization or branch to choose: named by the owner, so test data may go there. */
    entryChoice: text('entry_choice'),
    /** 'password' (Proov logs in) or 'session' (a pasted signed-in session, for sites whose only
     *  sign-in is Google / Microsoft; `secret` then holds the session, `login_url` a page only
     *  that account can open). */
    kind: text('kind').notNull().default('password'),
    /** When a pasted session stops working (earliest cookie expiry), if known. */
    sessionExpiresAt: timestamp('session_expires_at', { withTimezone: true }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    /** Result of the last login attempt: true worked, false failed, null never tried. */
    lastOk: boolean('last_ok'),
    lastMessage: text('last_message'),
    /** Deleted automatically after this time (null = kept until the customer deletes it). */
    deleteAfter: timestamp('delete_after', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ byProjectRole: uniqueIndex('site_logins_project_role').on(t.projectId, t.role) }),
);

// ---- site access: what Proov needs to reach a protected site at all ----
// Sent only to the site's own host and subdomains; both secrets are sealed like passwords.
export const siteAccess = pgTable('site_access', {
  projectId: uuid('project_id')
    .primaryKey()
    .references(() => projects.id, { onDelete: 'cascade' }),
  /** Header the owner's firewall (e.g. a Cloudflare skip rule) lets through; its value is sealed. */
  bypassHeader: text('bypass_header'),
  bypassSecret: jsonb('bypass_secret').$type<{ v: 1; kid: string; dek: string; data: string }>(),
  /** Staging password (HTTP basic auth): sealed {"username","password"}. */
  basicAuth: jsonb('basic_auth').$type<{ v: 1; kid: string; dek: string; data: string }>(),
  /** A bearer token for testing an API with no pages to sign in on: sealed, sent only with API checks. */
  apiToken: jsonb('api_token').$type<{ v: 1; kid: string; dek: string; data: string }>(),
  testPhone: jsonb('test_phone').$type<{ v: 1; kid: string; dek: string; data: string }>(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// ---- gatekeeper & consent ----
export const gatekeeperChecks = pgTable('gatekeeper_checks', {
  id: pk(),
  url: text('url').notNull(),
  result: gatekeeperVerdict('result').notNull(),
  reason: text('reason'),
  facts: jsonb('facts').$type<Record<string, unknown>>(),
  createdAt: createdAt(),
});

export const consentRecords = pgTable('consent_records', {
  id: pk(),
  projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'restrict' }),
  scanId: uuid('scan_id'),
  verifications: jsonb('verifications').$type<unknown>().notNull(),
  permissions: jsonb('permissions').$type<unknown>().notNull(),
  envAttestation: text('env_attestation'),
  termsVersion: text('terms_version').notNull(),
  byUser: uuid('by_user').references(() => users.id),
  ip: text('ip'),
  createdAt: createdAt(), // immutable: no updatedAt
});

// ---- scans ----
export const scans = pgTable(
  'scans',
  {
    id: pk(),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    environmentId: uuid('environment_id').references(() => environments.id),
    type: scanType('type').notNull(),
    status: scanStatus('status').notNull().default('queued'),
    profiles: jsonb('profiles').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    budget: jsonb('budget').$type<Record<string, number>>(),
    cost: jsonb('cost').$type<Record<string, number>>(),
    buildId: text('build_id'), // commit/build tested, per run
    target: text('target'),
    /** Set when the scan was started by a scheduled monitor. */
    monitorId: uuid('monitor_id'),
    options: jsonb('options').$type<Record<string, unknown>>(),
    /** Live progress: { stage, pagesDone, pagesTotal, message }. */
    progress: jsonb('progress').$type<Record<string, unknown>>(),
    /** Checklist items the verdict was computed from (recomputed on review changes). */
    checklist: jsonb('checklist').$type<unknown[]>(),
    /** Site profile: P1–P4, platform, locales, signals. */
    profile: jsonb('profile').$type<Record<string, unknown>>(),
    /** Score per area (0–100). */
    scores: jsonb('scores').$type<Record<string, number>>(),
    /** Coverage summary + not-covered list. */
    coverage: jsonb('coverage').$type<Record<string, unknown>>(),
    error: text('error'),
    verdict: verdict('verdict'),
    verdictReasons: jsonb('verdict_reasons').$type<string[]>(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    /** Counted in its month's scans (org_usage); a failed scan gives it back, once
     *  (packages/pipeline/src/plan-limits.ts giveScanBack). */
    counted: boolean('counted').notNull().default(true),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    /** Someone asked to stop: the scan ends early and keeps what it found. */
    stopRequestedAt: timestamp('stop_requested_at', { withTimezone: true }),
    /** What Proov asked the person who started the scan, and their answers (written by the API only). */
    questions: jsonb('questions').$type<ScanQuestion[]>(),
    createdAt: createdAt(),
  },
  (t) => ({ byProject: index('scans_project').on(t.projectId) }),
);

// ---- pages ----
export const pages = pgTable(
  'pages',
  {
    id: pk(),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    host: text('host').notNull(),
    url: text('url'),
    title: text('title'),
    routePattern: text('route_pattern').notNull(),
    state: text('state'),
    role: text('role'),
    locale: text('locale'),
    foundBy: text('found_by'),
    parentId: uuid('parent_id'),
    templateFingerprint: text('template_fingerprint'),
    representative: boolean('representative').notNull().default(false),
    contentHash: text('content_hash'),
    confirmedByCustomer: boolean('confirmed_by_customer').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => ({ byProject: index('pages_project').on(t.projectId) }),
);

export const pageResults = pgTable('page_results', {
  id: pk(),
  scanId: uuid('scan_id').notNull().references(() => scans.id, { onDelete: 'cascade' }),
  pageId: uuid('page_id').notNull().references(() => pages.id, { onDelete: 'cascade' }),
  depth: pageDepth('depth').notNull(),
  status: pageStatus('status').notNull(),
  /** Tested logged in as this role (site_logins.role); null = tested as a visitor. */
  role: text('role'),
  /** Compared with the same page in the site's previous scan: share of pixels changed per screen
   *  size, the previous screenshot and a picture marking the change. */
  // Picture comparisons: with the previous scan, and (engines) with Chrome's picture at the same size.
  visual: jsonb('visual').$type<{
    previousScanId: string;
    shots: { viewport: string; changedPercent: number; previousKey: string; diffKey?: string }[];
    engines?: { engine: string; viewport: string; differentPercent: number; diffKey?: string }[];
  }>(),
  httpStatus: integer('http_status'),
  elementsTested: integer('elements_tested').notNull().default(0),
  elementsTotal: integer('elements_total').notNull().default(0),
  /** [{ viewport, key }] — object-store keys of page screenshots. */
  screenshots: jsonb('screenshots').$type<{ viewport: string; key: string }[]>(),
  /** Performance (lab): lcp, cls, ttfb, load, bytes, requests. */
  metrics: jsonb('metrics').$type<Record<string, number>>(),
  notTestedReason: text('not_tested_reason'),
  /** Checks that failed on this page ("contrast: …") — the result is partial. */
  checkErrors: jsonb('check_errors').$type<string[]>(),
  /** Responsive result per screen size: [{ name, width, height, group, label, ok, contentWidth?, culprit? }]. */
  screens: jsonb('screens').$type<{ name: string; width: number; height: number; group: string; label: string; ok: boolean; contentWidth?: number; culprit?: string }[]>(),
  /** Console messages and network requests of the page (capped), for the evidence panel. */
  evidence: jsonb('evidence').$type<{ console: { at: number; type: string; text: string }[]; network: { at: number; url: string; method: string; type: string; status: number; ms: number | null; failure?: string }[] }>(),
  createdAt: createdAt(),
});

// ---- findings & evidence ----
export const findings = pgTable(
  'findings',
  {
    id: pk(),
    scanId: uuid('scan_id').notNull().references(() => scans.id, { onDelete: 'cascade' }),
    pageId: uuid('page_id').references(() => pages.id),
    fingerprint: text('fingerprint').notNull(),
    ruleId: text('rule_id'),
    /** How many pages share this finding (grouped site-wide / per template). */
    affectedPages: integer('affected_pages').notNull().default(1),
    type: findingType('type').notNull(),
    title: text('title').notNull(),
    url: text('url').notNull(),
    category: category('category').notNull(),
    severity: severity('severity').notNull(),
    confidence: confidence('confidence').notNull(),
    oracle: oracle('oracle').notNull(),
    owner: findingOwner('owner').notNull().default('site'),
    onCriticalFlow: boolean('on_critical_flow').notNull().default(false),
    env: jsonb('env').$type<Record<string, unknown>>().notNull(),
    steps: jsonb('steps').$type<string[]>().notNull(),
    expected: text('expected').notNull(),
    actual: text('actual').notNull(),
    reproductions: integer('reproductions').notNull().default(0),
    fixHint: text('fix_hint').notNull(),
    historyStatus: historyStatus('history_status').notNull().default('new'),
    customerStatus: customerStatus('customer_status').notNull().default('open'),
    deterministic: boolean('deterministic').notNull().default(false),
    /** Why a finding that met the bar for a bug is shown under "Needs review" instead: people
     *  marked this rule "Not a bug" again and again on this kind of site (pipeline lessons.ts). */
    reviewReason: jsonb('review_reason').$type<{ kind: 'rejected-here'; context: string; rejected: number; approved: number }>(),
    createdAt: createdAt(),
  },
  (t) => ({
    byScan: index('findings_scan').on(t.scanId),
    byFingerprint: index('findings_fingerprint').on(t.fingerprint),
  }),
);

export const evidence = pgTable('evidence', {
  id: pk(),
  findingId: uuid('finding_id').notNull().references(() => findings.id, { onDelete: 'cascade' }),
  type: text('type').notNull(), // video | trace | har | screenshot | dom | curl | network
  objectKey: text('object_key').notNull(),
  createdAt: createdAt(),
});

// ---- job queue (Postgres-backed; claimed with FOR UPDATE SKIP LOCKED) ----
export const jobs = pgTable(
  'jobs',
  {
    id: pk(),
    type: text('type').notNull(), // 'scan'
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    status: text('status').notNull().default('queued'), // queued | running | done | failed
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    lockedAt: timestamp('locked_at', { withTimezone: true }),
    runAfter: timestamp('run_after', { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => ({ byStatus: index('jobs_status').on(t.status, t.runAfter) }),
);

// ---- recurring issues across sites (deterministic part of the experience library) ----
// Shared by every organization, so counts only: no title or other text from a customer's site.
export const issuePatterns = pgTable('issue_patterns', {
  ruleId: text('rule_id').primaryKey(),
  category: text('category').notNull(),
  severity: text('severity').notNull(),
  sitesSeen: integer('sites_seen').notNull().default(0),
  occurrences: integer('occurrences').notNull().default(0),
  approved: integer('approved').notNull().default(0),
  rejected: integer('rejected').notNull().default(0),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
});

// Runtime experience library: anonymous lessons the AI curator abstracted and auto-accepted, shared by
// every org. status: accepted / pending (needs founder) / rejected; simhash + exactKey dedup new candidates.
export const learnedLessons = pgTable('learned_lessons', {
  id: text('id').primaryKey(),
  lesson: jsonb('lesson').$type<Record<string, unknown>>().notNull(),
  simhash: text('simhash').notNull(),
  exactKey: text('exact_key').notNull(),
  status: text('status').notNull().default('pending'),
  seen: integer('seen').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
});

/** The same judgements per kind of site ("platform:shopify", "profile:P4"): a rule people keep
 *  calling "Not a bug" on one kind of site is shown there for review, not as a bug (lessons.ts).
 *  Shared by every organization, so counts only. */
export const ruleContextStats = pgTable(
  'rule_context_stats',
  {
    ruleId: text('rule_id').notNull(),
    context: text('context').notNull(),
    approved: integer('approved').notNull().default(0),
    rejected: integer('rejected').notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.ruleId, t.context] }) }),
);

/** "Proov missed this": a bug the customer found that a scan did not report — the missed set of
 *  02 § Experience library. The organization's own (row-level security); never shared as text. */
export const missedReports = pgTable(
  'missed_reports',
  {
    id: pk(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    scanId: uuid('scan_id').references(() => scans.id, { onDelete: 'set null' }),
    pageUrl: text('page_url'),
    description: text('description').notNull(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => ({ byOrg: index('missed_reports_org').on(t.orgId, t.createdAt) }),
);

// ---- scheduled monitoring ----
export const monitors = pgTable(
  'monitors',
  {
    id: pk(),
    projectId: uuid('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    target: text('target').notNull(),
    /** Hours between runs (24 = daily, 168 = weekly). */
    intervalHours: integer('interval_hours').notNull().default(24),
    options: jsonb('options').$type<Record<string, unknown>>(),
    notifyEmail: text('notify_email'),
    slackWebhook: text('slack_webhook'),
    /** Microsoft Teams Workflows webhook (packages/notify isTeamsWebhook). */
    teamsWebhook: text('teams_webhook'),
    /** Alert only when something changed (new/regressed bugs, verdict change) — default. */
    onlyChanges: boolean('only_changes').notNull().default(true),
    enabled: boolean('enabled').notNull().default(true),
    nextRunAt: timestamp('next_run_at', { withTimezone: true }).notNull().defaultNow(),
    lastRunAt: timestamp('last_run_at', { withTimezone: true }),
    lastScanId: uuid('last_scan_id'),
    /** Scan whose result was last alerted on (so each finished scan alerts once). */
    lastNotifiedScanId: uuid('last_notified_scan_id'),
    createdAt: createdAt(),
  },
  (t) => ({ due: index('monitors_due').on(t.enabled, t.nextRunAt) }),
);

// ---- share links (expiring, revocable; only the token's hash is stored) ----
export const shareLinks = pgTable('share_links', {
  id: pk(),
  scanId: uuid('scan_id').notNull().references(() => scans.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  mode: text('mode').notNull().default('owner'), // owner | developer
  lang: text('lang').notNull().default('en'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  views: integer('views').notNull().default(0),
  createdAt: createdAt(),
});

// ---- issue trackers (GitHub Issues, Jira, Linear): where a site's findings are sent ----
export const issueTrackers = pgTable('issue_trackers', {
  projectId: uuid('project_id')
    .primaryKey()
    .references(() => projects.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(), // github | jira | linear
  /** What is connected, without secrets: "GitHub · acme/shop". */
  label: text('label').notNull(),
  /** The whole tracker setting, token included, sealed like site passwords. */
  config: jsonb('config').$type<{ v: 1; kid: string; dek: string; data: string }>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// When a ticket in the site's tracker reaches the team's "ready to test" status or label, its change
// is tested at test_url; the webhook proves itself with a secret whose hash alone is kept.
export const ticketTriggers = pgTable('ticket_triggers', {
  projectId: uuid('project_id')
    .primaryKey()
    .references(() => projects.id, { onDelete: 'cascade' }),
  enabled: boolean('enabled').notNull().default(true),
  status: text('status'),
  label: text('label'),
  testUrl: text('test_url').notNull(),
  envType: text('env_type').notNull().default('production'),
  commentBack: boolean('comment_back').notNull().default(true),
  /** Also test each pull request when it opens and when it gets new commits (GitHub). */
  pullRequests: boolean('pull_requests').notNull().default(false),
  secretHash: text('secret_hash').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Findings already sent to a tracker — by fingerprint, so the same problem found again in a
 *  later scan links to the existing issue instead of opening a duplicate. */
/** Recorded flows (packages/replay): steps with locator chains, replayed in every scan. */
export const flows = pgTable('flows', {
  id: pk(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  /** Start logged in as this saved test account (null = as a visitor). */
  role: text('role'),
  startUrl: text('start_url').notNull(),
  steps: jsonb('steps').$type<unknown[]>().notNull(),
  /** The last replay: outcome, failing step, message, when. */
  lastResult: jsonb('last_result').$type<Record<string, unknown>>(),
  createdAt: createdAt(),
});

export const sentIssues = pgTable(
  'sent_issues',
  {
    id: pk(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    fingerprint: text('fingerprint').notNull(),
    tracker: text('tracker').notNull(),
    /** Where it was sent: the tracker's label ("GitHub · owner/repo"), so an issue in one
     *  repository or project never stands in for another after the site switches tracker. */
    target: text('target').notNull().default(''),
    key: text('key').notNull(),
    url: text('url').notNull(),
    createdAt: createdAt(),
  },
  (t) => ({ once: uniqueIndex('sent_issues_once').on(t.projectId, t.fingerprint, t.target) }),
);

// ---- audit log ----
export const auditLog = pgTable('audit_log', {
  id: pk(),
  orgId: uuid('org_id').references(() => organizations.id),
  actorType: text('actor_type').notNull(), // user | agent | system
  actorId: text('actor_id'),
  action: text('action').notNull(),
  target: text('target'),
  meta: jsonb('meta').$type<Record<string, unknown>>(),
  createdAt: createdAt(),
});

// ---- a few relations (enough for the early queries) ----
export const orgRelations = relations(organizations, ({ many }) => ({
  memberships: many(memberships),
  projects: many(projects),
}));
export const projectRelations = relations(projects, ({ one, many }) => ({
  org: one(organizations, { fields: [projects.orgId], references: [organizations.id] }),
  environments: many(environments),
  scans: many(scans),
  pages: many(pages),
}));
export const scanRelations = relations(scans, ({ one, many }) => ({
  project: one(projects, { fields: [scans.projectId], references: [projects.id] }),
  findings: many(findings),
  pageResults: many(pageResults),
}));
export const findingRelations = relations(findings, ({ one, many }) => ({
  scan: one(scans, { fields: [findings.scanId], references: [scans.id] }),
  evidence: many(evidence),
}));
