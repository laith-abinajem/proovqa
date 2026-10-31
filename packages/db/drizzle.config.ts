import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'drizzle-kit';

// Migrations are generated from src/schema.ts into ./migrations.
// The database is DATABASE_URL, from the environment or the repository's .env (pnpm --filter runs
// here, in packages/db). There is no default: a guessed address once pointed at another
// project's Postgres on this machine. `db:generate` needs no database and runs without one.
const rootEnv = resolve(process.cwd(), '../../.env');
if (!process.env['DATABASE_URL'] && existsSync(rootEnv)) process.loadEnvFile(rootEnv);
const url = process.env['DATABASE_URL'];
const needsDatabase = process.argv.some((a) => ['migrate', 'push', 'pull', 'introspect', 'studio', 'check'].includes(a));
if (!url && needsDatabase) throw new Error('DATABASE_URL is not set — put it in the repository .env or the environment (see .env.example).');

export default defineConfig({
  schema: './src/schema.ts',
  out: './migrations',
  dialect: 'postgresql',
  dbCredentials: { url: url ?? '' },
});
