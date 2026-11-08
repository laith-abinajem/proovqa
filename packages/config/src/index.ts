// The ONE place the codebase reads environment variables. Every other package takes config
// as an argument. Validated with zod so a missing/malformed value fails fast and clearly.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { z } from 'zod';

/** Parse KEY=VALUE lines (no interpolation). Quotes around values are stripped. */
export function parseDotEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    out[key] = val;
  }
  return out;
}

/** Find the nearest .env walking up from `from` (stops at the repo root / 5 levels). */
function findDotEnv(from: string): string | null {
  let dir = resolve(from);
  for (let i = 0; i < 5; i++) {
    const p = join(dir, '.env');
    if (existsSync(p)) return p;
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) return null;
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
  return null;
}

/** process.env layered over the nearest .env file (real env vars always win). */
export function envWithDotFile(cwd = process.cwd()): NodeJS.ProcessEnv {
  const p = findDotEnv(cwd);
  if (!p) return process.env;
  return { ...parseDotEnv(readFileSync(p, 'utf8')), ...process.env };
}

const bool = z
  .union([z.boolean(), z.string()])
  .transform((v) => (typeof v === 'boolean' ? v : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())));

const Fields = z.object({
  DATABASE_URL: z.string().url().default('postgres://proov:proov@localhost:5433/proov'),
  STORAGE_DRIVER: z.enum(['s3', 'fs']).default('s3'),
  STORAGE_FS_ROOT: z.string().default('./data/artifacts'),
  S3_ENDPOINT: z.string().url().default('http://localhost:9102'),
  S3_ACCESS_KEY: z.string().default('proov'),
  S3_SECRET_KEY: z.string().default('proovproov'),
  S3_BUCKET: z.string().default('proov-artifacts'),
  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().default(1025),
  SMTP_FROM: z.string().default('Proov <alerts@proovqa.com>'),
  /** Public base URL used in alert emails and share links. */
  PUBLIC_BASE_URL: z.string().url().default('http://localhost:3001'),
  /** Public address of Proov's own website (apps/marketing), where ProovBot's page lives. */
  SITE_URL: z.string().url().default('http://localhost:3003'),
  SITE_PORT: z.coerce.number().default(3003),
  /** Secret for hashing share-link tokens. Required (>= 32 chars) in production. */
  SHARE_SECRET: z.string().default('dev-only-share-secret-change-me-0000000000'),
  /** Master key for the credentials vault (site logins are encrypted with it). Required
   *  (>= 32 chars) in production. Changing it makes saved passwords unreadable: they must
   *  be entered again. */
  VAULT_KEY: z.string().min(16).default('dev-only-vault-key-change-me-00000000000000'),
  /** The test inbox that receives sign-in codes and links for test accounts (Mailpit's API
   *  locally). In development it defaults to the docker-compose Mailpit; unset in production =
   *  email sign-in is off until an inbound-mail service is connected. */
  INBOX_URL: z.string().url().optional(),
  /** Domain of the test accounts' inbox addresses (qa-<site>-<role>@INBOX_DOMAIN). */
  INBOX_DOMAIN: z.string().default('inbox.proovqa.com'),
  ANTHROPIC_API_KEY: z.string().optional(),
  /** Comma-separated emails of Proov's founders: the only people who settle a learned lesson the
   *  AI was unsure about, since the lessons library is shared by every customer. */
  FOUNDER_EMAILS: z.string().default(''),
  SCANNER_USER_AGENT: z.string().default('ProovBot/0.1 (+https://proovqa.com/bot)'),
  API_PORT: z.coerce.number().default(3001),
  /** Run the scan worker inside the API process (one crash then stops both; `pnpm dev` and the
   *  servers run it as its own process). */
  EMBEDDED_WORKER: bool.default(true),
  /** Behind the hosting's load balancer: take the visitor's address from X-Forwarded-For, so
   *  the sign-in limits count each visitor, not the proxy. Off when nothing sits in front. */
  TRUST_PROXY: bool.default(false),
  /** The longest one scan may run before the worker stops it and frees its browsers. */
  SCAN_MAX_MINUTES: z.coerce.number().int().positive().default(120),
  /** Local development only: treat every target as owner-verified so active checks
   *  (element exercise) run and security details are shown. Refused in production. */
  LOCAL_DEV_TRUST_TARGETS: bool.default(false),
  /** Default page cap per scan. */
  SCAN_MAX_PAGES: z.coerce.number().default(40),
  /** Default cap of pages that get the full (browser) pass. */
  SCAN_MAX_FULL_PAGES: z.coerce.number().default(10),
  /** Pages tested at the same time inside one scan (each in its own browser). */
  SCAN_PAGE_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(3),
  /** Scans a worker runs at the same time. */
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(2),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
});

const Schema = Fields.superRefine((c, ctx) => {
  if (c.NODE_ENV === 'production' && c.LOCAL_DEV_TRUST_TARGETS) {
    ctx.addIssue({ code: 'custom', path: ['LOCAL_DEV_TRUST_TARGETS'], message: 'must be false in production' });
  }
  if (c.NODE_ENV === 'production' && (c.SHARE_SECRET.startsWith('dev-only') || c.SHARE_SECRET.length < 32)) {
    ctx.addIssue({ code: 'custom', path: ['SHARE_SECRET'], message: 'set a random secret of at least 32 characters in production' });
  }
  if (c.NODE_ENV === 'production' && (c.VAULT_KEY.startsWith('dev-only') || c.VAULT_KEY.length < 32)) {
    ctx.addIssue({ code: 'custom', path: ['VAULT_KEY'], message: 'set a random key of at least 32 characters in production' });
  }
});

export type Config = z.infer<typeof Schema>;

/** The public website's settings: none of the dashboard's secrets. */
const SiteSchema = Fields.pick({ PUBLIC_BASE_URL: true, SITE_URL: true, SITE_PORT: true });
export type SiteConfig = z.infer<typeof SiteSchema>;

function parse<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, source: NodeJS.ProcessEnv): T {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid configuration:\n${issues}`);
  }
  return parsed.data;
}

let cached: Config | null = null;

/** Load + validate config (cached). With no argument it reads process.env layered over the
 *  nearest .env file. Throws a readable error if invalid. */
export function loadConfig(env?: NodeJS.ProcessEnv): Config {
  if (!env && cached) return cached;
  const parsed = parse(Schema, env ?? envWithDotFile());
  if (!env) cached = parsed;
  return parsed;
}

/** The public website's config, read the same way. */
export function loadSiteConfig(env?: NodeJS.ProcessEnv): SiteConfig {
  return parse(SiteSchema, env ?? envWithDotFile());
}

/** Where the test inbox is, or null when email sign-in is off. */
export function inboxUrl(cfg: Config): string | null {
  return cfg.INBOX_URL ?? (cfg.NODE_ENV === 'production' ? null : 'http://localhost:8025');
}

/** True when this email is one of Proov's founders (FOUNDER_EMAILS), compared without case. */
export function isFounder(cfg: Config, email: string | null | undefined): boolean {
  const want = email?.trim().toLowerCase();
  if (!want) return false;
  return cfg.FOUNDER_EMAILS.split(',').some((e) => e.trim().toLowerCase() === want);
}

/** True when a real Claude key is present (otherwise the stub model client is used). */
export function hasAiKey(cfg: Config): boolean {
  return !!cfg.ANTHROPIC_API_KEY && cfg.ANTHROPIC_API_KEY.length > 10;
}
