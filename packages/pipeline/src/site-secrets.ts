// The exact secrets saved for a site, opened at the start of its scan so the AI gateway can strip
// them from every prompt. They are handed to the gateway only: never logged, stored or sent.

import { unseal, type SessionState, type TotpConfig, type VaultKey } from '@proov/auth-kit';
import { schema, type Db } from '@proov/db';
import { eq } from 'drizzle-orm';

type Sealed = Parameters<typeof unseal>[0];

/** A session also holds short ordinary values (lang=en); only a long one can be what keeps it signed in. */
const SESSION_KEY_MIN = 16;

const sessionKeys = (s: SessionState) => [...s.cookies.map((c) => c.value), ...s.origins.flatMap((o) => o.localStorage.map((i) => i.value))].filter((v) => v.length >= SESSION_KEY_MIN);

export async function siteSecrets(db: Db, vk: VaultKey, projectId: string): Promise<string[]> {
  // A secret sealed under another vault key opens for nobody: this scan cannot use it, so no page it reaches shows it.
  const open = (sealed: Sealed | null, read: (plain: string) => (string | undefined)[]) => {
    if (!sealed) return [];
    try {
      return read(unseal(sealed, vk, projectId));
    } catch {
      return [];
    }
  };
  const [logins, access, trackers] = await Promise.all([
    db.select({ kind: schema.siteLogins.kind, secret: schema.siteLogins.secret, totp: schema.siteLogins.totp }).from(schema.siteLogins).where(eq(schema.siteLogins.projectId, projectId)),
    db.select({ bypass: schema.siteAccess.bypassSecret, basicAuth: schema.siteAccess.basicAuth, apiToken: schema.siteAccess.apiToken, testPhone: schema.siteAccess.testPhone }).from(schema.siteAccess).where(eq(schema.siteAccess.projectId, projectId)),
    db.select({ config: schema.issueTrackers.config }).from(schema.issueTrackers).where(eq(schema.issueTrackers.projectId, projectId)),
  ]);
  const found = [
    ...logins.flatMap((l) => [
      ...open(l.secret, (plain) => (l.kind === 'session' ? sessionKeys(JSON.parse(plain) as SessionState) : [plain])),
      ...open(l.totp, (plain) => [(JSON.parse(plain) as TotpConfig).secret]),
    ]),
    ...access.flatMap((a) => [...open(a.bypass, (plain) => [plain]), ...open(a.basicAuth, (plain) => [(JSON.parse(plain) as { password: string }).password]), ...open(a.testPhone, (plain) => [plain]), ...open(a.apiToken, (plain) => [plain])]),
    ...trackers.flatMap((t) =>
      open(t.config, (plain) => {
        const config = JSON.parse(plain) as { token?: string; apiKey?: string };
        return [config.token, config.apiKey];
      }),
    ),
  ];
  return [...new Set(found.filter((s): s is string => !!s))];
}
