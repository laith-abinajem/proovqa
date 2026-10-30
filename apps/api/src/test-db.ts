// The API's own test database: `proov_api_test` on the same Postgres as local dev, or on
// TEST_DATABASE_URL / DATABASE_URL in CI. Separate from the pipeline's `proov_test`, which its
// tests use at the same time in the full gate.

export const ADMIN_URL = process.env['TEST_DATABASE_URL'] ?? process.env['DATABASE_URL'] ?? 'postgres://proov:proov@localhost:5433/proov';
export const API_TEST_DB_URL = ADMIN_URL.replace(/\/[^/?]+(\?|$)/, '/proov_api_test$1');
