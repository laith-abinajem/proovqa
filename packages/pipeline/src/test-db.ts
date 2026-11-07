// Test database shared by the DB-backed tests: `proov_test` on the same Postgres as local dev
// (docker compose up -d postgres), or TEST_DATABASE_URL / DATABASE_URL in CI.
import { schema, type Db } from '@proov/db';
import { eq, inArray } from 'drizzle-orm';

export const ADMIN_URL = process.env['TEST_DATABASE_URL'] ?? process.env['DATABASE_URL'] ?? 'postgres://proov:proov@localhost:5433/proov';
export const TEST_DB_URL = ADMIN_URL.replace(/\/[^/?]+(\?|$)/, '/proov_test$1');

/** A test server gets a random port, and a site an earlier test left at that address would bring its logins,
 *  flows and history into this one: it is removed, with all it holds, before the test uses the address. */
export async function freshSite(db: Db, url: string): Promise<void> {
  const ids = (await db.select({ id: schema.projects.id }).from(schema.projects).where(eq(schema.projects.origin, new URL(url).origin.toLowerCase()))).map((p) => p.id);
  if (!ids.length) return;
  await db.delete(schema.scans).where(inArray(schema.scans.projectId, ids));
  await db.delete(schema.consentRecords).where(inArray(schema.consentRecords.projectId, ids));
  await db.delete(schema.projects).where(inArray(schema.projects.id, ids));
}
