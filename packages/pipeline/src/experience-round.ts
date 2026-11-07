// Experience round (02 § pipeline step 7b): what Proov learned from other scans, matched to this
// site and surfaced as recommended checks — the point where each scan makes the next one smarter.

import { schema, type Db } from '@proov/db';
import { anonymityHits, loadLessons, type Kind, type Lesson } from '@proov/experience';
import { eq } from 'drizzle-orm';

export interface RecommendedCheck {
  title: string;
  how: string;
  why: string;
  severity: string;
}

const PLATFORM_KIND: Array<[string, Kind]> = [
  ['shopify', 'shop'],
  ['salla', 'shop'],
  ['zid', 'shop'],
  ['woocommerce', 'shop'],
  ['magento', 'shop'],
  ['wordpress', 'shop'],
];

/** The lesson kinds that fit this site; 'any' always, plus a guess from the platform, else the broad default. */
export function inferKinds(profile: { platform?: string | null } | null | undefined): Kind[] {
  const kinds = new Set<Kind>(['any']);
  const p = (profile?.platform ?? '').toLowerCase();
  for (const [kw, k] of PLATFORM_KIND) if (p.includes(kw)) kinds.add(k);
  if (kinds.size === 1) for (const k of ['crm', 'admin', 'booking'] as const) kinds.add(k);
  return [...kinds];
}

/** All lessons Proov can draw on: the seed library plus the accepted learned ones, by id (learned wins). */
export async function loadLibrary(db: Db): Promise<Lesson[]> {
  const rows = await db.select({ lesson: schema.learnedLessons.lesson }).from(schema.learnedLessons).where(eq(schema.learnedLessons.status, 'accepted'));
  const byId = new Map<string, Lesson>();
  for (const l of await loadLessons()) byId.set(l.id, l);
  for (const r of rows) {
    const l = r.lesson as unknown as Lesson;
    // Learned under an older check, a lesson that names anything specific is not shown to anyone.
    if (l?.id && !anonymityHits(l).length) byId.set(l.id, l);
  }
  return [...byId.values()];
}

// Prefer lessons Proov does not already fully catch, so the recommendations add something.
const rank = (l: Lesson): number => (l.proov === 'no' ? 2 : l.proov === 'partly' ? 1 : 0);

/** The learned lessons worth checking on this kind of site, most impactful first. */
export function recommendedChecks(lessons: Lesson[], profile: { platform?: string | null } | null | undefined, max = 8): RecommendedCheck[] {
  const kinds = new Set(inferKinds(profile));
  return lessons
    .filter((l) => !l.negative && l.detectable && l.kind.some((k) => k === 'any' || kinds.has(k)))
    .sort((a, b) => rank(b) - rank(a) || b.seen - a.seen)
    .slice(0, max)
    .map((l) => ({ title: l.title, how: l.catch, why: l.proovIdea || l.symptom, severity: l.severity }));
}
