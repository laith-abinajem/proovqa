// The ONE place the codebase reads environment variables. Every other package takes config
// as an argument. Validated with zod so a missing/malformed value fails fast and clearly.

import { z } from 'zod';

const Schema = z.object({
  DATABASE_URL: z.string().url().default('postgres://proov:proov@localhost:5433/proov'),
  S3_ENDPOINT: z.string().url().default('http://localhost:9102'),
  S3_ACCESS_KEY: z.string().default('proov'),
  S3_SECRET_KEY: z.string().default('proovproov'),
  S3_BUCKET: z.string().default('proov-artifacts'),
  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().default(1025),
  ANTHROPIC_API_KEY: z.string().optional(),
  SCANNER_USER_AGENT: z.string().default('ProovBot/0.1 (+https://proovqa.com/bot)'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
});

export type Config = z.infer<typeof Schema>;

let cached: Config | null = null;

/** Load + validate config from process.env (cached). Throws a readable error if invalid. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  if (cached) return cached;
  const parsed = Schema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid configuration:\n${issues}`);
  }
  cached = parsed.data;
  return cached;
}

/** True when a real Claude key is present (otherwise the stub model client is used). */
export function hasAiKey(cfg: Config): boolean {
  return !!cfg.ANTHROPIC_API_KEY && cfg.ANTHROPIC_API_KEY.length > 10;
}
