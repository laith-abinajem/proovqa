// Reports that are not bugs, set aside before anything is read by a model: feature requests,
// chores, docs, questions and empty reports, by their labels and titles. Only what is plainly not
// a bug is dropped; anything unclear stays for the reader. AI-free.

import type { Report } from './corpus.js';

const NOT_BUG_LABEL = /^(type:\s*)?(enhancement|feature( request)?|question|documentation|docs|chore|refactor|dependencies|duplicate|invalid|wontfix|spam|wcrt-invalid|type-spam|good first issue)$/i;
const NOT_BUG_TITLE = /^(chore|docs?|refactor|feat|build|ci|test|perf)(\(.+?\))?!?:|^\[?(feature request|feature|question|proposal|rfc|docs?)\]?[:\s]/i;

/** Why a report is plainly not a bug, or null when it may be one. */
export function notABug(r: Pick<Report, 'title' | 'body' | 'labels'>): string | null {
  const label = r.labels.find((l) => NOT_BUG_LABEL.test(l.trim()));
  if (label) return `label "${label}"`;
  if (NOT_BUG_TITLE.test(r.title.trim())) return 'title says it is not a bug report';
  if ((r.title + r.body).replace(/\s+/g, '').length < 15) return 'empty';
  return null;
}
