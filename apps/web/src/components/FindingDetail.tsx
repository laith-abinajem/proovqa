import { AlertOctagon, Check, CircleHelp, ClipboardCopy, ExternalLink, FileText, Loader2, RotateCcw, Send, ShieldAlert, ThumbsDown } from 'lucide-react';
import { useState } from 'react';
import { api, TRACKER_NAME, type CustomerStatus, type Finding, type PageResult, type Tracker } from '../api.js';
import { ago, CATEGORY_LABEL, SEVERITY_LABEL } from '../format.js';
import { SeverityTag, useCopy, useToast } from '../ui.js';
import { EvidenceDock } from './Evidence.js';

const STATUS_LABEL: Record<string, string> = { disputed: 'Marked not a bug', 'accepted-risk': 'Risk accepted', 'wont-fix': "Won't fix" };
const VIEW_LABEL: Record<string, string> = { element: 'The problem', mobile: 'Phone', tablet: 'Tablet', desktop: 'Desktop' };

export interface VerdictUpdate {
  verdict: string;
  reasons: string[];
}

/** Everything about one finding: assessment, evidence, steps, network/console, actions. */
export function FindingDetail({
  finding,
  pages = [],
  onChanged,
  tracker = null,
}: {
  finding: Finding;
  pages?: PageResult[];
  onChanged: (f: Finding, v?: VerdictUpdate) => void;
  /** The site's issue tracker: shows "Send to GitHub / Jira / Linear". */
  tracker?: Tracker | null;
}) {
  const toast = useToast();
  const [sending, setSending] = useState(false);
  const send = async () => {
    setSending(true);
    try {
      const r = await api.sendIssue(finding.id);
      onChanged({ ...finding, issue: { tracker: r.tracker, key: r.key, url: r.url } });
      toast(r.existing ? `Already in ${TRACKER_NAME[r.tracker as Tracker['kind']] ?? r.tracker} as ${r.key}` : `Created ${r.key}`);
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setSending(false);
    }
  };
  const { copy, view } = useCopy();
  const status = finding.customerStatus ?? 'open';
  const isBug = (finding.type ?? 'bug') === 'bug';
  const page = pages.find((p) => p.url === finding.url);
  const shots = [
    ...(finding.shotSrc && !page?.shots.some((s) => s.src === finding.shotSrc) ? [{ viewport: 'element', src: finding.shotSrc }] : []),
    ...(page?.shots.filter((s) => s.viewport !== 'desktop-full') ?? []),
  ];
  const [shotView, setShotView] = useState(shots[0]?.viewport ?? '');
  const shot = shots.find((s) => s.viewport === shotView) ?? shots[0];
  const failingUrl = (finding.ruleId === 'net-4xx' || finding.ruleId === 'net-5xx') && finding.actual ? finding.actual.split('\n')[1] : undefined;

  const setStatus = async (s: CustomerStatus) => {
    try {
      const r = await api.setFindingStatus(finding.id, s);
      onChanged({ ...finding, customerStatus: s }, { verdict: r.verdict, reasons: r.reasons });
      toast(s === 'open' ? 'Reopened' : STATUS_LABEL[s] ?? 'Updated');
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  const steps = (finding.steps ?? []).filter((s) => !s.startsWith('All affected pages:'));
  const allPages = (finding.steps ?? []).find((s) => s.startsWith('All affected pages:'));
  const reps = finding.reproductions ?? 1;

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div>
        <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
          <SeverityTag value={finding.severity} />
          <div style={{ fontWeight: 600, fontSize: 16, lineHeight: 1.35 }}>{finding.title}</div>
        </div>
        <div className="row wrap" style={{ gap: 6, marginTop: 10 }}>
          <span className="badge">{SEVERITY_LABEL[finding.severity]}</span>
          <span className="badge">{CATEGORY_LABEL[finding.category] ?? finding.category}</span>
          {isBug ? (
            <span className="badge v-ready">
              <Check size={11} /> Verified{finding.deterministic ? ' · rule check' : ` · reproduced ${reps}/${reps}`}
            </span>
          ) : null}
          {finding.historyStatus === 'new' ? <span className="badge tag-new">new</span> : null}
          {finding.historyStatus === 'regressed' ? <span className="badge tag-regressed">came back</span> : null}
          {finding.seenInScans && finding.seenInScans > 1 ? <span className="badge">seen in {finding.seenInScans} scans · first {ago(finding.firstSeen)}</span> : null}
          {finding.affectedPages && finding.affectedPages > 1 ? <span className="badge">{finding.affectedPages} pages</span> : null}
          {status !== 'open' ? <span className="badge v-ready-with-risks">{STATUS_LABEL[status]}</span> : null}
        </div>
      </div>

      {/* Assessment: what Proov saw and why it is (or might not be) a bug */}
      <div className={`assess ${isBug ? 'bug' : 'review'}`}>
        <div className="row" style={{ gap: 8, fontWeight: 600 }}>
          {isBug ? <AlertOctagon size={15} /> : <CircleHelp size={15} />}
          {isBug ? 'Verified bug' : finding.type === 'needs-review' ? 'Needs review — not proven' : 'Note — not a bug'}
        </div>
        <div className="assess-grid">
          <div className="eyebrow">What Proov saw</div>
          <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{finding.actual ?? finding.title}</div>
          {finding.expected && finding.expected !== 'Conforms to the rule' ? (
            <>
              <div className="eyebrow">Expected</div>
              <div>{finding.expected}</div>
            </>
          ) : null}
          <div className="eyebrow">How to fix</div>
          <div>{finding.fixHint}</div>
        </div>
      </div>
      {finding.whyNotBug ? (
        <div className="doubt">
          <b>Why this might not be a bug:</b> {finding.whyNotBug.en}
        </div>
      ) : null}

      {shot ? (
        <div>
          {shots.length > 1 ? (
            <div className="seg" style={{ marginBottom: 8 }}>
              {shots.map((s) => (
                <button key={s.viewport} className={shot.viewport === s.viewport ? 'on' : ''} onClick={() => setShotView(s.viewport)}>
                  {VIEW_LABEL[s.viewport] ?? s.viewport}
                </button>
              ))}
            </div>
          ) : null}
          <a className="shot-frame evidence" href={shot.src} target="_blank" rel="noreferrer" title="Open full size">
            <img src={shot.src} alt={`${VIEW_LABEL[shot.viewport] ?? shot.viewport} screenshot`} />
          </a>
        </div>
      ) : null}

      <div>
        <div className="eyebrow">Steps to see it</div>
        <ol style={{ margin: '6px 0 0', paddingInlineStart: 20, color: 'var(--text-muted)' }}>
          {steps.map((s, i) => (
            <li key={i} style={{ marginBottom: 4, wordBreak: 'break-word' }}>
              {s}
            </li>
          ))}
        </ol>
        <a href={finding.url} target="_blank" rel="noreferrer" className="row faint" style={{ gap: 6, marginTop: 8, fontSize: 12.5, wordBreak: 'break-all' }} dir="ltr">
          {finding.url} <ExternalLink size={12} />
        </a>
        {allPages ? (
          <details style={{ marginTop: 8 }}>
            <summary className="muted" style={{ cursor: 'pointer', fontSize: 12.5 }}>
              All affected pages
            </summary>
            <div className="code" style={{ marginTop: 8 }} dir="ltr">
              {allPages.replace('All affected pages: ', '').split(' , ').join('\n')}
            </div>
          </details>
        ) : null}
      </div>

      {finding.videoSrc || finding.traceSrc ? (
        <div>
          <div className="eyebrow" style={{ marginBottom: 8 }}>
            Recording of the page
          </div>
          {finding.videoSrc ? <video className="shot-frame" src={finding.videoSrc} controls muted preload="metadata" style={{ width: '100%' }} /> : null}
          {finding.traceSrc ? (
            <div className="faint" style={{ fontSize: 12.5, marginTop: 6 }}>
              <a href={finding.traceSrc} download>
                Download the Playwright trace
              </a>{' '}
              — open it at{' '}
              <a href="https://trace.playwright.dev" target="_blank" rel="noreferrer">
                trace.playwright.dev
              </a>{' '}
              to step through the page load, its network and the DOM.
            </div>
          ) : null}
        </div>
      ) : null}

      {page?.id && page.hasEvidence ? (
        <div>
          <div className="eyebrow" style={{ marginBottom: 8 }}>
            Evidence from the page
          </div>
          <EvidenceDock pageResultId={page.id} {...(failingUrl ? { focusUrl: failingUrl } : {})} />
        </div>
      ) : null}

      <div className="row wrap" style={{ gap: 8, borderTop: '1px solid var(--border)', paddingTop: 14 }}>
        <button className="btn primary sm" onClick={() => void copy('Fix prompt', api.fixPrompt(finding.id))}>
          <ClipboardCopy size={14} /> Copy fix prompt
        </button>
        <button className="btn sm" onClick={() => void copy('Issue', api.issueMarkdown(finding.id))}>
          <FileText size={14} /> Copy as issue
        </button>
        {finding.issue ? (
          <a className="btn sm" href={finding.issue.url} target="_blank" rel="noreferrer" title="The issue opened for this problem">
            {TRACKER_NAME[finding.issue.tracker as Tracker['kind']] ?? finding.issue.tracker} {finding.issue.key} <ExternalLink size={12} />
          </a>
        ) : tracker ? (
          <button className="btn sm" disabled={sending} onClick={() => void send()} title={`Open an issue in ${tracker.label}`}>
            {sending ? <Loader2 size={14} className="spin" /> : <Send size={14} />} Send to {TRACKER_NAME[tracker.kind]}
          </button>
        ) : null}
        <span className="sp" />
        {status === 'open' ? (
          <>
            <button className="btn sm" onClick={() => void setStatus('accepted-risk')} title="Known and accepted — stops affecting the verdict">
              <ShieldAlert size={14} /> Accept risk
            </button>
            <button className="btn sm" onClick={() => void setStatus('wont-fix')}>
              <Check size={14} /> Won't fix
            </button>
            <button className="btn sm danger" onClick={() => void setStatus('disputed')} title="Teaches Proov: this rule was wrong here">
              <ThumbsDown size={14} /> Not a bug
            </button>
          </>
        ) : (
          <button className="btn sm" onClick={() => void setStatus('open')}>
            <RotateCcw size={14} /> Reopen
          </button>
        )}
      </div>
      {view}
    </div>
  );
}

/** Last N scans as coloured squares (verdict colour; newest last). */
export function HistorySquares({ items, current }: { items: { id: string; verdict: string | null; score: number | null; createdAt: string }[]; current?: string }) {
  if (!items.length) return <span className="faint">—</span>;
  return (
    <span className="row" style={{ gap: 4 }}>
      {items.map((h) => (
        <a
          key={h.id}
          href={`#/scan/${h.id}`}
          title={`${new Date(h.createdAt).toLocaleString()} · ${h.verdict ?? ''} · score ${h.score ?? '—'}`}
          className={`sq v-${h.verdict ?? 'failed'}${h.id === current ? ' cur' : ''}`}
        />
      ))}
    </span>
  );
}
