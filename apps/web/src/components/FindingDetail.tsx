import { AlertOctagon, Check, CircleHelp, ClipboardCopy, ExternalLink, FileText, Loader2, RotateCcw, Send, ShieldAlert, ThumbsDown } from 'lucide-react';
import { useState } from 'react';
import { api, TRACKER_NAME, type CustomerStatus, type Finding, type PageResult, type Tracker } from '../api.js';
import { ago, arText, CATEGORY_LABEL, dateTimeText, findingTitle, SEVERITY_LABEL, stepLine } from '../format.js';
import { currentLang, tr } from '../i18n.js';
import { SeverityTag, useCopy, useToast } from '../ui.js';
import { EvidenceDock } from './Evidence.js';
import { useShotViewer } from './ShotViewer.js';

const STATUS_LABEL = (): Record<string, string> => ({
  disputed: tr('Marked not a bug', 'صُنِّف بأنه ليس خطأ'),
  'accepted-risk': tr('Risk accepted', 'تم قبول المخاطرة'),
  'wont-fix': tr("Won't fix", 'لن يتم إصلاحه'),
});
const VIEW_LABEL = (): Record<string, string> => ({
  element: tr('The problem', 'موضع المشكلة'),
  mobile: tr('Phone', 'الهاتف'),
  tablet: tr('Tablet', 'الجهاز اللوحي'),
  desktop: tr('Desktop', 'سطح المكتب'),
});

export interface VerdictUpdate {
  verdict: string;
  reasons: string[];
}

/** Everything about one finding: assessment, evidence, steps, network/console, actions. */
/** What Proov saw, without the title it starts with (the report stores "title\ndetail", with the
 *  title before " (N pages)" was added to a grouped finding). */
function sawDetail(f: Finding): string {
  const saw = f.actual ?? '';
  const title = f.title.replace(/ \(\d+ pages\)$/, '');
  return (saw.startsWith(title) ? saw.slice(title.length) : saw).replace(/^\s+/, '');
}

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
      const name = TRACKER_NAME[r.tracker as Tracker['kind']] ?? r.tracker;
      toast(
        r.followUp === 'reopened'
          ? tr(`Reopened ${r.key} in ${name} — it was closed, but Proov still finds it`, `أُعيد فتح ${r.key} في ${name} — كانت مغلقة لكن Proov ما زال يرصدها`)
          : r.followUp === 'commented'
            ? tr(`Commented on ${r.key} in ${name} — it is closed, but Proov still finds it`, `أُضيف تعليق على ${r.key} في ${name} — مغلقة لكن Proov ما زال يرصدها`)
            : r.existing
              ? tr(`${r.key} in ${name} is still open — nothing to change`, `${r.key} في ${name} ما زالت مفتوحة — لا شيء يتغيّر`)
              : tr(`Created ${r.key}`, `تم إنشاء ${r.key}`),
      );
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
  const viewer = useShotViewer();
  const shotAlt = (viewport: string) => tr(`${VIEW_LABEL()[viewport] ?? viewport} screenshot`, `لقطة شاشة: ${VIEW_LABEL()[viewport] ?? viewport}`);
  const title = findingTitle(finding);
  const viewShots = shots.map((s) => ({
    src: s.src,
    alt: shotAlt(s.viewport),
    caption: (
      <span>
        <b>{VIEW_LABEL()[s.viewport] ?? s.viewport}</b> ·{' '}
        <span className="faint" dir={title.dir}>
          {title.text}
        </span>
      </span>
    ),
  }));
  const failingUrl = (finding.ruleId === 'net-4xx' || finding.ruleId === 'net-5xx') && finding.actual ? finding.actual.split('\n')[1] : undefined;

  const setStatus = async (s: CustomerStatus) => {
    try {
      const r = await api.setFindingStatus(finding.id, s);
      onChanged({ ...finding, customerStatus: s }, { verdict: r.verdict, reasons: r.reasons });
      toast(s === 'open' ? tr('Reopened', 'تمت إعادة الفتح') : STATUS_LABEL()[s] ?? tr('Updated', 'تم التحديث'));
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
          <div style={{ fontWeight: 600, fontSize: 16, lineHeight: 1.35 }} dir={findingTitle(finding).dir}>
            {findingTitle(finding).text}
          </div>
        </div>
        <div className="row wrap" style={{ gap: 6, marginTop: 10 }}>
          <span className="badge">{SEVERITY_LABEL[finding.severity]}</span>
          <span className="badge">{CATEGORY_LABEL[finding.category] ?? finding.category}</span>
          {isBug ? (
            <span className="badge v-ready">
              <Check size={11} />{' '}
              {tr(`Verified${finding.deterministic ? ' · rule check' : ` · reproduced ${reps}/${reps}`}`, `مؤكَّد${finding.deterministic ? ' · فحص بالقاعدة' : ` · تكرّر ${reps}/${reps}`}`)}
            </span>
          ) : null}
          {finding.historyStatus === 'new' ? <span className="badge tag-new">{tr('new', 'جديد')}</span> : null}
          {finding.historyStatus === 'regressed' ? <span className="badge tag-regressed">{tr('came back', 'عاد من جديد')}</span> : null}
          {finding.seenInScans && finding.seenInScans > 1 ? (
            <span className="badge">
              {tr(`seen in ${finding.seenInScans} scans · first ${ago(finding.firstSeen)}`, `رُصد في ${finding.seenInScans} من الفحوصات · أول مرة ${ago(finding.firstSeen)}`)}
            </span>
          ) : null}
          {finding.affectedPages && finding.affectedPages > 1 ? <span className="badge">{tr(`${finding.affectedPages} pages`, `الصفحات المتأثرة: ${finding.affectedPages}`)}</span> : null}
          {status !== 'open' ? <span className="badge v-ready-with-risks">{STATUS_LABEL()[status]}</span> : null}
        </div>
      </div>

      {/* Assessment: what Proov saw and why it is (or might not be) a bug */}
      <div className={`assess ${isBug ? 'bug' : 'review'}`}>
        <div className="row" style={{ gap: 8, fontWeight: 600 }}>
          {isBug ? <AlertOctagon size={15} /> : <CircleHelp size={15} />}
          {isBug ? tr('Verified bug', 'خطأ مؤكَّد') : finding.type === 'needs-review' ? tr('Needs review — not proven', 'يحتاج إلى مراجعة — غير مُثبَت') : tr('Note — not a bug', 'ملاحظة — ليس خطأ')}
        </div>
        <div className="assess-grid">
          <div className="eyebrow">{tr('What Proov saw', 'ما رصده Proov')}</div>
          {currentLang() === 'ar' && finding.titleAr ? (
            // The checks write the detail in English; it is shown in Arabic when its shape is
            // known (detail-ar.ts), otherwise in English under the Arabic title.
            <div className="stack" style={{ gap: 6 }}>
              <div>{arText(finding.titleAr)}</div>
              {finding.detailAr ? (
                <div className="faint" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 13 }} dir="rtl" lang="ar">
                  {arText(finding.detailAr)}
                </div>
              ) : sawDetail(finding) ? (
                <div className="faint" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 13 }} dir="ltr" lang="en">
                  <span className="eyebrow" dir="rtl" lang="ar" style={{ display: 'block' }}>
                    التفاصيل التقنية (بالإنجليزية)
                  </span>
                  {sawDetail(finding)}
                </div>
              ) : null}
            </div>
          ) : (
            <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }} dir="auto">
              {finding.actual ?? finding.title}
            </div>
          )}
          {finding.expected && finding.expected !== 'Conforms to the rule' ? (
            <>
              <div className="eyebrow">{tr('Expected', 'المتوقع')}</div>
              <div>{finding.expected}</div>
            </>
          ) : null}
          <div className="eyebrow">{tr('How to fix', 'طريقة الإصلاح')}</div>
          <div>{tr(finding.fixHint, arText(finding.fixHintAr ?? finding.fixHint))}</div>
        </div>
      </div>
      {finding.whyNotBug ? (
        <div className="doubt">
          <b>{tr('Why this might not be a bug:', 'لماذا قد لا يكون هذا خطأ:')}</b> {tr(finding.whyNotBug.en, finding.whyNotBug.ar)}
        </div>
      ) : null}

      {shot ? (
        <div>
          {shots.length > 1 ? (
            <div className="seg" style={{ marginBottom: 8 }}>
              {shots.map((s) => (
                <button key={s.viewport} className={shot.viewport === s.viewport ? 'on' : ''} onClick={() => setShotView(s.viewport)}>
                  {VIEW_LABEL()[s.viewport] ?? s.viewport}
                </button>
              ))}
            </div>
          ) : null}
          <button type="button" className="shot-frame evidence" onClick={() => viewer.show(viewShots, shots.indexOf(shot))} title={tr('View larger', 'عرض أكبر')}>
            <img src={shot.src} alt={shotAlt(shot.viewport)} />
          </button>
          {viewer.view}
        </div>
      ) : null}

      <div>
        <div className="eyebrow">{tr('Steps to see it', 'خطوات ظهور المشكلة')}</div>
        <ol style={{ margin: '6px 0 0', paddingInlineStart: 20, color: 'var(--text-muted)' }}>
          {steps.map((s, i) => (
            <li key={i} style={{ marginBottom: 4, wordBreak: 'break-word' }} dir="auto">
              {stepLine(s)}
            </li>
          ))}
        </ol>
        <a href={finding.url} target="_blank" rel="noreferrer" className="row faint" style={{ gap: 6, marginTop: 8, fontSize: 12.5, wordBreak: 'break-all' }} dir="ltr">
          {finding.url} <ExternalLink size={12} />
        </a>
        {allPages ? (
          <details style={{ marginTop: 8 }}>
            <summary className="muted" style={{ cursor: 'pointer', fontSize: 12.5 }}>
              {tr('All affected pages', 'كل الصفحات المتأثرة')}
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
            {tr('Recording of the page', 'تسجيل للصفحة')}
          </div>
          {finding.videoSrc ? <video className="shot-frame" src={finding.videoSrc} controls muted preload="metadata" style={{ width: '100%' }} /> : null}
          {finding.traceSrc ? (
            <div className="faint" style={{ fontSize: 12.5, marginTop: 6 }}>
              <a href={finding.traceSrc} download>
                {tr('Download the Playwright trace', 'تنزيل ملف تتبّع Playwright')}
              </a>{' '}
              {tr('— open it at', '— افتحه في')}{' '}
              <a href="https://trace.playwright.dev" target="_blank" rel="noreferrer" dir="ltr">
                trace.playwright.dev
              </a>{' '}
              {tr('to step through the page load, its network and the DOM.', 'لتتبّع تحميل الصفحة وطلبات الشبكة وDOM خطوة بخطوة.')}
            </div>
          ) : null}
        </div>
      ) : null}

      {page?.id && page.hasEvidence ? (
        <div>
          <div className="eyebrow" style={{ marginBottom: 8 }}>
            {tr('Evidence from the page', 'أدلة من الصفحة')}
          </div>
          <EvidenceDock pageResultId={page.id} {...(failingUrl ? { focusUrl: failingUrl } : {})} />
        </div>
      ) : null}

      <div className="row wrap" style={{ gap: 8, borderTop: '1px solid var(--border)', paddingTop: 14 }}>
        <button className="btn primary sm" onClick={() => void copy(tr('Fix prompt', 'موجّه الإصلاح'), api.fixPrompt(finding.id))}>
          <ClipboardCopy size={14} /> {tr('Copy fix prompt', 'نسخ موجّه الإصلاح')}
        </button>
        <button className="btn sm" onClick={() => void copy(tr('Issue', 'التذكرة'), api.issueMarkdown(finding.id))}>
          <FileText size={14} /> {tr('Copy as issue', 'نسخ كتذكرة')}
        </button>
        {finding.issue ? (
          <>
            <a className="btn sm" href={finding.issue.url} target="_blank" rel="noreferrer" title={tr('The issue opened for this problem', 'التذكرة المفتوحة لهذه المشكلة')}>
              {TRACKER_NAME[finding.issue.tracker as Tracker['kind']] ?? finding.issue.tracker} {finding.issue.key} <ExternalLink size={12} />
            </a>
            {tracker ? (
              <button
                className="btn sm"
                disabled={sending}
                onClick={() => void send()}
                title={tr('If the team closed the issue, Proov reopens it with a note that the problem is still there', 'إن أغلق الفريق التذكرة، يعيد Proov فتحها مع ملاحظة بأن المشكلة ما زالت موجودة')}
              >
                {sending ? <Loader2 size={14} className="spin" /> : <Send size={14} />} {tr('Send again', 'إرسال مجددًا')}
              </button>
            ) : null}
          </>
        ) : tracker ? (
          <button className="btn sm" disabled={sending} onClick={() => void send()} title={tr(`Open an issue in ${tracker.label}`, `فتح تذكرة في ${tracker.label}`)}>
            {sending ? <Loader2 size={14} className="spin" /> : <Send size={14} />} {tr(`Send to ${TRACKER_NAME[tracker.kind]}`, `إرسال إلى ${TRACKER_NAME[tracker.kind]}`)}
          </button>
        ) : null}
        <span className="sp" />
        {status === 'open' ? (
          <>
            <button className="btn sm" onClick={() => void setStatus('accepted-risk')} title={tr('Known and accepted — stops affecting the verdict', 'معروفة ومقبولة — لم تعد تؤثر في الحكم')}>
              <ShieldAlert size={14} /> {tr('Accept risk', 'قبول المخاطرة')}
            </button>
            <button className="btn sm" onClick={() => void setStatus('wont-fix')}>
              <Check size={14} /> {tr("Won't fix", 'لن يتم إصلاحه')}
            </button>
            <button className="btn sm danger" onClick={() => void setStatus('disputed')} title={tr('Teaches Proov: this rule was wrong here', 'يتعلّم Proov أن هذه القاعدة كانت خاطئة هنا')}>
              <ThumbsDown size={14} /> {tr('Not a bug', 'ليس خطأ')}
            </button>
          </>
        ) : (
          <button className="btn sm" onClick={() => void setStatus('open')}>
            <RotateCcw size={14} /> {tr('Reopen', 'إعادة الفتح')}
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
          title={tr(`${dateTimeText(h.createdAt)} · ${h.verdict ?? ''} · score ${h.score ?? '—'}`, `${dateTimeText(h.createdAt)} · ${h.verdict ?? ''} · النتيجة ${h.score ?? '—'}`)}
          className={`sq v-${h.verdict ?? 'failed'}${h.id === current ? ' cur' : ''}`}
        />
      ))}
    </span>
  );
}
