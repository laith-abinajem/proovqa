// Abstraction (02 § Experience library, step 2): the small model turns a confirmed bug into one
// anonymous, reusable lesson. anonymityHits is the hard gate — a lesson naming any specific is dropped.

import { anonymityHits, AREAS, CHECKS, COVERAGE, KINDS, SAFETY, SEVERITIES, type Area, type Kind, type Lesson } from '@proov/experience';
import type { GroupedFinding } from './findings.js';
import type { ModelGateway } from './triage.js';

const SYSTEM = [
  'You turn one confirmed website bug into a general, reusable QA lesson for any other site.',
  'The lesson must name NO company, product, URL, email, person, number, ticket, code or quoted text — only words that fit any site.',
  'Reply with ONE JSON object and nothing else, these keys only:',
  '{"title","kind":["crm"|"booking"|"shop"|"payments"|"messaging"|"marketing"|"admin"|"mobile-app"|"api"|"any"],',
  `"area":one of ${AREAS.join('/')},`,
  '"symptom","trigger","cause","catch","oracle",',
  '"check":"deterministic"|"input-set"|"charter","safety":"read-only"|"test-data"|"test-env-only",',
  '"severity":"S1"|"S2"|"S3"|"S4","detectable":true|false,',
  '"proov":"yes"|"partly"|"no","proovIdea":"<the check that would catch it, empty if proov is yes>"}.',
].join('\n');

// A conservative over-estimate so the gateway's budget guard reserves enough before each call.
const ESTIMATE = { inputTokens: 700, outputTokens: 220, usd: 0.0002 };

function promptFor(g: GroupedFinding, kindHint: string): string {
  const f = g.finding;
  return [
    `Kind of site: ${kindHint}`,
    `Title: ${f.title}`,
    `Area: ${f.category}`,
    `Severity: ${f.severity}`,
    `Steps: ${f.steps.join(' | ')}`,
    `Expected: ${f.expected}`,
    `Actual: ${f.actual}`,
  ].join('\n');
}

function slug(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'lesson';
}

const inSet = <T extends string>(set: readonly T[], v: unknown): v is T => typeof v === 'string' && (set as readonly string[]).includes(v);

/** Builds a validated, anonymous Lesson from the model's JSON, or null when it is malformed or names a specific. */
export function lessonFrom(json: string, id: string): Lesson | null {
  const m = /\{[\s\S]*\}/.exec(json);
  if (!m) return null;
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(m[0]) as Record<string, unknown>;
  } catch {
    return null;
  }
  const rawKind = o['kind'];
  const kindList = Array.isArray(rawKind) ? rawKind : typeof rawKind === 'string' ? [rawKind] : [];
  const kind = kindList.filter((k): k is Kind => inSet(KINDS, k));
  const text = (k: string): string | null => (typeof o[k] === 'string' && (o[k] as string).trim() ? (o[k] as string).trim() : null);
  const title = text('title');
  const symptom = text('symptom');
  const trigger = text('trigger');
  const cause = text('cause');
  const katch = text('catch');
  const oracle = text('oracle');
  if (!kind.length || !title || !symptom || !trigger || !cause || !katch || !oracle) return null;
  if (!inSet(AREAS, o['area']) || !inSet(CHECKS, o['check']) || !inSet(SAFETY, o['safety']) || !inSet(SEVERITIES, o['severity']) || !inSet(COVERAGE, o['proov'])) return null;
  const proov = o['proov'] as Lesson['proov'];
  const lesson: Lesson = {
    id,
    title,
    kind,
    area: o['area'] as Area,
    symptom,
    trigger,
    cause,
    catch: katch,
    oracle,
    check: o['check'] as Lesson['check'],
    safety: o['safety'] as Lesson['safety'],
    severity: o['severity'] as Lesson['severity'],
    detectable: o['detectable'] === true,
    proov,
    proovIdea: proov === 'yes' ? '' : (text('proovIdea') ?? ''),
    negative: false,
    seen: 1,
  };
  if (proov !== 'yes' && !lesson.proovIdea) return null;
  return anonymityHits(lesson).length ? null : lesson;
}

export interface AbstractResult {
  lessons: Lesson[];
  reviewed: number;
}

/** Turns the scan's confirmed bugs into anonymous candidate lessons for founder review. */
export async function abstractFindings(gateway: ModelGateway, groups: GroupedFinding[], kindHint: string, opts: { max?: number } = {}): Promise<AbstractResult> {
  const bugs = groups.filter((g) => g.finding.type === 'bug').slice(0, opts.max ?? 15);
  const lessons: Lesson[] = [];
  const ids = new Set<string>();
  let reviewed = 0;
  for (const g of bugs) {
    let text: string;
    try {
      const res = await gateway.run({ tier: 'small', system: SYSTEM, prompt: promptFor(g, kindHint), estimatedCost: ESTIMATE });
      text = res.text;
    } catch {
      break; // AI off / budget reached / allowance used up — stop abstracting this scan
    }
    reviewed++;
    let id = slug(g.finding.title);
    while (ids.has(id)) id = `${id}-2`;
    const lesson = lessonFrom(text, id);
    if (lesson) {
      ids.add(id);
      lessons.push(lesson);
    }
  }
  return { lessons, reviewed };
}
