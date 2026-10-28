import { defineConfig } from 'drizzle-kit';

// Migrations are generated from src/schema.ts into ./migrations.
// DATABASE_URL is only needed for `db:generate` / `db:migrate`, not for typecheck.
export default defineConfig({
  schema: './src/schema.ts',
  out: './migrations',
  dialect: 'postgresql',
  dbCredentials: {
    url: process.env['DATABASE_URL'] ?? 'postgres://localhost:5432/proov_dev',
  },
});
