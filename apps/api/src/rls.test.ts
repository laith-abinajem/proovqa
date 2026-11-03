// The second lock between customers, proven in the database itself (migration 0024): with a
// handle scoped to one organization, Postgres returns and accepts only that organization's rows —
// whatever the query forgets to say. Runs on the API's test database (proov_api_test).

import { closeDb, createDb, orgScoped, schema } from '@proov/db';
import { loadLibrary } from '@proov/pipeline';
import { eq, sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { API_TEST_DB_URL } from './test-db.js';

const db = createDb(API_TEST_DB_URL);
afterAll(() => closeDb(API_TEST_DB_URL));

/** Tables that hold no single organization's data: sign-in tokens and limits (the owner's only),
 *  the job queue, the shared learning counts and anonymous lessons, first-contact results and the migrations log. */
const SYSTEM_TABLES = ['email_tokens', 'sign_in_limits', 'jobs', 'issue_patterns', 'rule_context_stats', 'learned_lessons', 'gatekeeper_checks'];

async function organization(name: string) {
  const [org] = await db.insert(schema.organizations).values({ name }).returning({ id: schema.organizations.id });
  const [user] = await db.insert(schema.users).values({ email: `${name}-${Date.now()}@rls.test` }).returning({ id: schema.users.id });
  await db.insert(schema.memberships).values({ orgId: org!.id, userId: user!.id, role: 'owner' });
  const [project] = await db
    .insert(schema.projects)
    .values({ orgId: org!.id, name, origin: `https://${name}-${Date.now()}.rls.test`, baseUrls: [], allowedHosts: [] })
    .returning({ id: schema.projects.id });
  const [scan] = await db.insert(schema.scans).values({ projectId: project!.id, type: 'audit', status: 'done' }).returning({ id: schema.scans.id });
  const [finding] = await db
    .insert(schema.findings)
    .values({ scanId: scan!.id, fingerprint: name, ruleId: 'x', type: 'bug', title: `${name} bug`, url: 'https://x.test/', category: 'functional', severity: 'S3', confidence: 'high', oracle: 'purpose', env: {}, steps: [], expected: 'x', actual: 'y', reproductions: 2, fixHint: 'z' })
    .returning({ id: schema.findings.id });
  return { org: org!.id, user: user!.id, project: project!.id, scan: scan!.id, finding: finding!.id };
}

describe('row-level security', () => {
  it('a handle for one organization sees and changes only its own rows, whatever the query asks', async () => {
    const a = await organization('alpha');
    const b = await organization('beta');
    const asA = orgScoped(db, a.org);

    // Queries that name no organization at all still get only A's rows.
    expect((await asA.select({ id: schema.organizations.id }).from(schema.organizations)).map((r) => r.id)).toEqual([a.org]);
    expect((await asA.select({ id: schema.projects.id }).from(schema.projects)).map((r) => r.id)).toEqual([a.project]);
    expect((await asA.select({ id: schema.findings.id }).from(schema.findings)).map((r) => r.id)).toEqual([a.finding]);
    expect((await asA.select({ id: schema.users.id }).from(schema.users)).map((r) => r.id)).toEqual([a.user]);
    // Asking for B's scan by its id: not found.
    expect(await asA.select().from(schema.scans).where(eq(schema.scans.id, b.scan))).toEqual([]);
    // Changing B's finding: nothing changes.
    expect(await asA.update(schema.findings).set({ customerStatus: 'disputed' }).where(eq(schema.findings.id, b.finding)).returning({ id: schema.findings.id })).toEqual([]);
    // Writing into B's site: refused by the database.
    await expect(asA.insert(schema.scans).values({ projectId: b.project, type: 'audit', status: 'queued' })).rejects.toThrow(/row-level security/);
    // A transaction is held to the same organization.
    expect(await asA.transaction(async (tx) => (await tx.select({ id: schema.scans.id }).from(schema.scans)).map((r) => r.id))).toEqual([a.scan]);
    // And it still works for A's own rows.
    expect(await asA.update(schema.findings).set({ customerStatus: 'disputed' }).where(eq(schema.findings.id, a.finding)).returning({ id: schema.findings.id })).toEqual([{ id: a.finding }]);
  });

  it('every table holds a policy, or is on the short list of system tables', async () => {
    const rows = (await db.execute(sql`select c.relname as name, c.relrowsecurity as rls from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'`)) as unknown as { name: string; rls: boolean }[];
    const open = rows.filter((r) => !r.rls).map((r) => r.name).sort();
    expect(open).toEqual([...SYSTEM_TABLES].sort());
  });

  it('a signed-in report can read the shared lessons library through the organization handle', async () => {
    const a = await organization('lessons');
    const lessons = await loadLibrary(orgScoped(db, a.org));
    expect(lessons.length).toBeGreaterThan(0);
  });
});
