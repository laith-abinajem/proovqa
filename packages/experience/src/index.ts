export { jsonLines, labelOf, reportOf, type Label, type Report } from './corpus.js';
export { bitsApart, Deduper, exactKey, NEAR_BITS, normalise, simHash, type DedupeResult } from './dedupe.js';
export { notABug } from './triage.js';
export { GroupCounter, type GroupStat } from './rank.js';
export { AUDIT, auditSample, judgeBatch, wilsonLow, type AuditVerdict } from './audit.js';
export {
  anonymityHits,
  AREAS,
  assertAnonymous,
  CHECKS,
  COVERAGE,
  KINDS,
  LIBRARY_PATH,
  loadLessons,
  SAFETY,
  SEVERITIES,
  teachesProov,
  type Area,
  type Kind,
  type Lesson,
} from './lessons.js';
