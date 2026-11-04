// A ticket key in its tracker's shape, or nothing: keys go into the tracker's API addresses, so a key
// from a webhook or a pasted text that is anything else ("1/../..") never reaches one.

import type { TrackerKind } from './index.js';

const NUMBER = /^#?(\d{1,9})$/;
const PROJECT_KEY = /^([A-Za-z][A-Za-z0-9_]{0,19}-\d{1,9})$/;

/** "#45" (GitHub, GitLab) or "WEB-12" (Jira, Linear), normalized; null when the key has another shape. */
export function ticketKey(kind: TrackerKind, key: string): string | null {
  const m = (kind === 'github' || kind === 'gitlab' ? NUMBER : PROJECT_KEY).exec(key.trim());
  if (!m) return null;
  return kind === 'github' || kind === 'gitlab' ? `#${m[1]}` : m[1]!.toUpperCase();
}
