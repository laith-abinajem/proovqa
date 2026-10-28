# @proov/db

Postgres schema (Drizzle ORM) and client. Schema lives in [`src/schema.ts`](src/schema.ts); enum values are imported from `@proov/core` so the database and the domain model never drift (guarded by `schema.test.ts`).

## Generating migrations

Run once a database is available:

```bash
export DATABASE_URL=postgres://user:pass@host:5432/proov
pnpm --filter @proov/db db:generate   # writes SQL to ./migrations
pnpm --filter @proov/db db:migrate    # applies them
```

Note: `db:generate` bundles the schema with esbuild. Because the schema imports enum
values from the `@proov/core` workspace package (using `.js` specifiers on `.ts` sources),
generation runs in CI/dev with the DB set up, not during plain typecheck. If esbuild
cannot resolve the workspace import at generate time, build `@proov/core` first
(`pnpm --filter @proov/core build`) so compiled `.js` files exist.

Tables cover Phases 0–2 of the scan pipeline (orgs, projects, environments, gatekeeper,
consent, scans, pages, findings, evidence, audit log). Later-phase tables are added with
their phase.
