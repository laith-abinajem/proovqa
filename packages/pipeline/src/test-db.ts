// Test database shared by the DB-backed tests: `proov_test` on the same Postgres as local dev
// (docker compose up -d postgres), or TEST_DATABASE_URL / DATABASE_URL in CI.

export const ADMIN_URL = process.env['TEST_DATABASE_URL'] ?? process.env['DATABASE_URL'] ?? 'postgres://proov:proov@localhost:5433/proov';
export const TEST_DB_URL = ADMIN_URL.replace(/\/[^/?]+(\?|$)/, '/proov_test$1');
