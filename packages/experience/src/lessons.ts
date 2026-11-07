// The lessons library (02 § Experience library, the Abstract step): anonymous, reusable know-how
// about kinds of bugs; assertAnonymous keeps a company, repo, ticket or person out at build time.

import { jsonLines } from './corpus.js';

export const KINDS = ['crm', 'booking', 'shop', 'payments', 'messaging', 'marketing', 'admin', 'mobile-app', 'api', 'any'] as const;
export const AREAS = [
  'forms', 'lists-search', 'records', 'login-accounts', 'permissions', 'payments', 'messages-notifications',
  'calendar-time', 'files-media', 'reports-dashboards', 'imports-exports', 'integrations', 'navigation',
  'layout', 'mobile', 'rtl-language', 'performance', 'errors-stability', 'api', 'security', 'background-jobs', 'data-integrity',
] as const;
export const CHECKS = ['deterministic', 'input-set', 'charter'] as const;
export const SAFETY = ['read-only', 'test-data', 'test-env-only'] as const;
export const SEVERITIES = ['S1', 'S2', 'S3', 'S4'] as const;
export const COVERAGE = ['yes', 'partly', 'no'] as const;

export type Kind = (typeof KINDS)[number];
export type Area = (typeof AREAS)[number];

/** One reusable testing lesson: a kind of bug and how to find it on any site. */
export interface Lesson {
  /** Stable slug, unique in the library. */
  id: string;
  title: string;
  kind: Kind[];
  area: Area;
  /** What the user sees. */
  symptom: string;
  /** How to make it happen. */
  trigger: string;
  /** Short generic cause word (validation, timezone, race, …). */
  cause: string;
  /** How a tester reproduces and checks it. */
  catch: string;
  /** What "correct" looks like. */
  oracle: string;
  check: (typeof CHECKS)[number];
  safety: (typeof SAFETY)[number];
  severity: (typeof SEVERITIES)[number];
  /** An outside tester with a login could find it without private business rules. */
  detectable: boolean;
  /** Whether Proov's current checks catch it. */
  proov: (typeof COVERAGE)[number];
  /** The check that would catch it; empty when proov is "yes". */
  proovIdea: string;
  /** Looks like a bug but is correct on some sites (lowers false alarms). */
  negative: boolean;
  /** Roughly how many real bugs this lesson stands for, for ranking. */
  seen: number;
}

/** A specific that must never appear in a lesson: a ticket ref, repo, org or named product. */
const FORBIDDEN: readonly RegExp[] = [
  /#\d+/,
  /\b[a-z0-9][a-z0-9.-]*#\d+\b/i,
  /\bcrm-[a-z]+\b/i,
  /-llc\b/i,
  /\bshophawk\b/i,
  /\bsmarthawk\b/i,
  /\btintix\b/i,
  // A site's own address, a person, an account or a record: never in a lesson every other site's report may show.
  /https?:\/\/|\bwww\./i,
  /\b[a-z0-9-]+\.(?:com|net|org|io|co|sa|ae|eg|jo|kw|qa|bh|om|uk|de|fr|dev|app|ai|me|info|biz|shop|store|online|site|tech|cloud|xyz)\b/i,
  /[^\s@]+@[^\s@]+\.[a-z]{2,}/i,
  /\+?\d[\d\s().-]{6,}\d/,
  /\b\d{5,}\b/,
];

const TEXT_FIELDS: readonly (keyof Lesson)[] = ['title', 'symptom', 'trigger', 'cause', 'catch', 'oracle', 'proovIdea'];

/** The specifics found in a lesson's text, empty when it is clean. A vendor named as a class (a payment gateway, a social network) is not a specific. */
export function anonymityHits(l: Lesson): string[] {
  const hits: string[] = [];
  for (const f of TEXT_FIELDS) {
    const v = l[f];
    if (typeof v !== 'string') continue;
    for (const re of FORBIDDEN) {
      const m = re.exec(v);
      if (m) hits.push(`${l.id}.${String(f)}: "${m[0]}"`);
    }
  }
  return hits;
}

/** Throws when a lesson carries a specific the library must not store. */
export function assertAnonymous(l: Lesson): void {
  const hits = anonymityHits(l);
  if (hits.length) throw new Error(`lesson is not anonymous — ${hits.join('; ')}`);
}

function isLesson(v: unknown): v is Lesson {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o['id'] === 'string' &&
    typeof o['title'] === 'string' &&
    Array.isArray(o['kind']) &&
    o['kind'].every((k) => (KINDS as readonly string[]).includes(k as string)) &&
    (AREAS as readonly string[]).includes(o['area'] as string) &&
    TEXT_FIELDS.every((f) => typeof o[f] === 'string') &&
    (CHECKS as readonly string[]).includes(o['check'] as string) &&
    (SAFETY as readonly string[]).includes(o['safety'] as string) &&
    (SEVERITIES as readonly string[]).includes(o['severity'] as string) &&
    (COVERAGE as readonly string[]).includes(o['proov'] as string) &&
    typeof o['detectable'] === 'boolean' &&
    typeof o['negative'] === 'boolean' &&
    typeof o['seen'] === 'number'
  );
}

/** The library file that ships with the package. */
export const LIBRARY_PATH = new URL('../library/lessons.jsonl', import.meta.url);

/** Reads and validates the lessons library (one JSON object per line). Throws on a bad or non-anonymous line. */
export async function loadLessons(path: URL | string = LIBRARY_PATH): Promise<Lesson[]> {
  const lessons: Lesson[] = [];
  const ids = new Set<string>();
  const src = typeof path === 'string' ? path : path.pathname;
  for await (const line of jsonLines(src)) {
    if (!isLesson(line)) throw new Error(`malformed lesson: ${JSON.stringify(line).slice(0, 120)}`);
    if (ids.has(line.id)) throw new Error(`duplicate lesson id: ${line.id}`);
    ids.add(line.id);
    assertAnonymous(line);
    lessons.push(line);
  }
  return lessons;
}

/** Lessons whose kind matches the site and that a new check could win (Proov misses or partly catches), most impactful first. */
export function winnableFor(lessons: Lesson[], kind: Kind): Lesson[] {
  return lessons
    .filter((l) => l.proov !== 'yes' && l.detectable && (l.kind.includes(kind) || l.kind.includes('any')))
    .sort((a, b) => b.seen - a.seen);
}
