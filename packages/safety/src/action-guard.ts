// Action guard — decides whether a single agent action may run, and enforces submission caps.
// Complements the network guard: this works at the agent-action level (click/fill/delete/submit).

import type { EnvironmentType } from '@proov/core';
import { endsSession, switchesAccount } from './session-guard.js';

export type ActionVerb =
  | 'navigate' | 'click' | 'fill' | 'select' | 'check' | 'press' | 'hover' | 'drag'
  | 'upload' | 'download' | 'scroll' | 'wait_for' | 'go_back' | 'reload'
  | 'switch_locale' | 'set_viewport' | 'login' | 'open_inbox' | 'read_otp' | 'assert'
  | 'submit' | 'delete';

export interface AgentAction {
  verb: ActionVerb;
  /** Human-readable label of the target control (its accessible name / text). */
  targetLabel: string;
  /** For submit/delete: a key identifying the form/record (used for caps and ownership). */
  formKey?: string;
  /** True when the record being acted on was created by our agent this scan. */
  onOwnRecord?: boolean;
}

export interface ActionContext {
  envType: EnvironmentType;
  /** Permitted form/action keys the customer ticked (per-form permission). */
  permittedForms: string[];
  /** Text patterns the customer forbids (denylist). */
  denylist: string[];
}

export type ActionDecision = { allow: true } | { allow: false; reason: string };

// Destructive verbs in English and Arabic (label-based signal).
const DESTRUCTIVE = /\b(delete|remove|cancel|close account|deactivate|destroy|wipe)\b|حذف|إلغاء|إزالة|إيقاف/i;
// Archiving changes a record as deleting does; a link named "Archive" is only a list of old posts.
const ARCHIVE = /\barchive\b|أرشفة/i;

const READ_ONLY_VERBS = new Set<ActionVerb>([
  'navigate', 'hover', 'scroll', 'wait_for', 'go_back', 'reload', 'switch_locale', 'set_viewport', 'assert', 'read_otp', 'open_inbox',
]);

export function isDestructive(label: string): boolean {
  return DESTRUCTIVE.test(label);
}

/** True when a control with this label archives something; callers leave links out. */
export function archives(label: string): boolean {
  return ARCHIVE.test(label);
}

export type LabelRisk = 'ends-session' | 'deletes' | 'switches-account';

/** What pressing a control with this label risks, or null: archiving counts for any control but a link. */
export function labelRisk(label: string, role?: string): LabelRisk | null {
  if (endsSession(label)) return 'ends-session';
  if (isDestructive(label) || (role !== 'link' && archives(label))) return 'deletes';
  return switchesAccount(label) ? 'switches-account' : null;
}

export function guardAction(action: AgentAction, ctx: ActionContext): ActionDecision {
  // Denylist always wins.
  if (ctx.denylist.some((p) => p && action.targetLabel.toLowerCase().includes(p.toLowerCase()))) {
    return { allow: false, reason: 'denylisted' };
  }

  // Read-only verbs are always fine.
  if (READ_ONLY_VERBS.has(action.verb)) return { allow: true };

  // Logging out would silently turn the rest of a logged-in test into a visitor test.
  if (endsSession(action.targetLabel)) return { allow: false, reason: 'ends-session' };

  // Switching to another workspace moves every later test, and every write, there.
  if (switchesAccount(action.targetLabel)) return { allow: false, reason: 'switches-account' };

  // Destructive actions.
  if (action.verb === 'delete' || isDestructive(action.targetLabel) || archives(action.targetLabel)) {
    if (ctx.envType === 'production') return { allow: false, reason: 'destructive-blocked-on-production' };
    if (!action.onOwnRecord) return { allow: false, reason: 'destructive-only-on-own-records' };
    return { allow: true };
  }

  // Submit / state-changing clicks on production need an explicit per-form permission.
  if (action.verb === 'submit' || action.verb === 'upload') {
    if (ctx.envType === 'test') return { allow: true };
    if (action.formKey && ctx.permittedForms.includes(action.formKey)) return { allow: true };
    return { allow: false, reason: 'submission-not-permitted-on-production' };
  }

  // click/fill/select/etc. that don't submit are allowed (the network guard still blocks writes).
  return { allow: true };
}

/** Per-form submission cap: one real valid submission per form per scan on production. */
export class SubmissionCaps {
  private readonly counts = new Map<string, number>();
  constructor(private readonly maxPerForm = 1) {}

  /** Try to consume one submission for a form. Returns false when the cap is reached. */
  tryConsume(formKey: string): boolean {
    const n = this.counts.get(formKey) ?? 0;
    if (n >= this.maxPerForm) return false;
    this.counts.set(formKey, n + 1);
    return true;
  }

  used(formKey: string): number {
    return this.counts.get(formKey) ?? 0;
  }
}
