// A tracker's webhook, read: which ticket moved, and whether it moved to where the team said "ready
// to test" — a status (Jira, Linear) or a label (any tracker). Payload text is data, never trusted.

import type { TrackerConfig, TrackerKind } from './index.js';
import { ticketKey } from './keys.js';

export interface TicketEvent {
  key: string;
  /** The status the ticket moved to in this event, when it moved. */
  movedTo?: string;
  /** Labels this event added. */
  labelsAdded: string[];
  /** The event is about a pull request. `moved`: it opened or got new commits. `ready`: not a draft,
   *  and from this repository; a fork's code and text are a stranger's. */
  pull?: { sha: string; moved: boolean; ready: boolean };
  /** Where the ticket lives: the repository (GitHub), project path or id (GitLab), project key
   *  (Jira) or team key (Linear). */
  scope: string;
}

export interface TicketTrigger {
  /** Jira and Linear: the status name that means "ready to test". */
  status?: string | null;
  /** Any tracker: the label that means "ready to test". */
  label?: string | null;
  /** Test each pull request when it opens and when it gets new commits. */
  pullRequests?: boolean | null;
}

const PULL_MOVED = new Set(['opened', 'reopened', 'ready_for_review', 'synchronize']);
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const names = (v: unknown, key: string): string[] => (Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : str(obj(x)[key]))).filter(Boolean) : []);
const added = (now: string[], before: string[]) => now.filter((n) => !before.includes(n));

/** The ticket event in a webhook from this kind of tracker, or null when it is not about a ticket. */
export function ticketEvent(kind: TrackerKind, headers: Record<string, string | string[] | undefined>, payload: unknown): TicketEvent | null {
  const p = obj(payload);
  if (kind === 'jira') {
    const issue = obj(p['issue']);
    const key = ticketKey('jira', str(issue['key']));
    if (!key) return null;
    const items = Array.isArray(obj(p['changelog'])['items']) ? (obj(p['changelog'])['items'] as unknown[]).map(obj) : [];
    const status = items.find((i) => str(i['field']).toLowerCase() === 'status');
    const labels = items.find((i) => str(i['field']).toLowerCase() === 'labels');
    const movedTo = status ? str(status['toString']) : str(p['webhookEvent']) === 'jira:issue_created' ? str(obj(obj(issue['fields'])['status'])['name']) : '';
    const labelsAdded = labels ? added(str(labels['toString']).split(/\s+/).filter(Boolean), str(labels['fromString']).split(/\s+/).filter(Boolean)) : [];
    return { key, ...(movedTo ? { movedTo } : {}), labelsAdded, scope: key.split('-')[0]! };
  }
  if (kind === 'github') {
    if (str(headers['x-github-event']) === 'pull_request') {
      const pr = obj(p['pull_request']);
      const key = ticketKey('github', str(pr['number']) || str(p['number']));
      if (!key) return null;
      const action = str(p['action']);
      const head = obj(pr['head']);
      const sha = str(head['sha']).slice(0, 40);
      const scope = str(obj(p['repository'])['full_name']);
      const from = str(obj(head['repo'])['full_name']);
      return {
        key,
        labelsAdded: action === 'labeled' && str(obj(p['label'])['name']) ? [str(obj(p['label'])['name'])] : [],
        scope,
        pull: { sha, moved: PULL_MOVED.has(action) && !!sha, ready: pr['draft'] !== true && same(from, scope) },
      };
    }
    if (str(headers['x-github-event']) !== 'issues') return null;
    const key = ticketKey('github', str(obj(p['issue'])['number']));
    if (!key) return null;
    const labelsAdded = str(p['action']) === 'labeled' && str(obj(p['label'])['name']) ? [str(obj(p['label'])['name'])] : [];
    return { key, labelsAdded, scope: str(obj(p['repository'])['full_name']) };
  }
  if (kind === 'gitlab') {
    if (str(p['object_kind']) !== 'issue') return null;
    const key = ticketKey('gitlab', str(obj(p['object_attributes'])['iid']));
    if (!key) return null;
    const labels = obj(obj(p['changes'])['labels']);
    const project = obj(p['project']);
    return { key, labelsAdded: added(names(labels['current'], 'title'), names(labels['previous'], 'title')), scope: `${str(project['path_with_namespace'])} ${str(project['id'])}` };
  }
  if (str(p['type']) !== 'Issue') return null;
  const data = obj(p['data']);
  const key = ticketKey('linear', str(data['identifier']));
  if (!key) return null;
  const from = obj(p['updatedFrom']);
  const movedTo = 'stateId' in from || str(p['action']) === 'create' ? str(obj(data['state'])['name']) : '';
  // Linear says which label ids changed, not which were added; a trigger label it now carries counts.
  const labelsAdded = 'labelIds' in from ? names(data['labels'], 'name') : [];
  return { key, ...(movedTo ? { movedTo } : {}), labelsAdded, scope: key.split('-')[0]! };
}

/** Whether the event's ticket lives where the connected tracker points: a ticket elsewhere is
 *  never read, tested or commented on, even when its key looks the same. */
export function fromTracker(e: TicketEvent, t: TrackerConfig): boolean {
  if (t.kind === 'github') return same(e.scope, t.repo);
  if (t.kind === 'gitlab') return e.scope.split(' ').some((s) => s !== '' && same(s, t.project));
  return same(e.scope, t.kind === 'jira' ? t.project : t.team);
}

/** Whether the event is the ticket reaching the team's "ready to test" status or label. */
export function triggers(e: TicketEvent, t: TicketTrigger): boolean {
  if (e.pull) {
    if (!t.pullRequests || !e.pull.ready) return false;
    if (e.pull.moved) return true;
  }
  if (t.status && e.movedTo && same(e.movedTo, t.status)) return true;
  return !!t.label && e.labelsAdded.some((l) => same(l, t.label!));
}
