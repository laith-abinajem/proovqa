import { Copy, Loader2, RefreshCw, Trash2, Zap } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, type TicketTrigger, type Tracker } from '../api.js';
import { tr } from '../i18n.js';
import { Skeleton, useAsync, useCopy, useToast } from '../ui.js';

const STEPS: Record<Tracker['kind'], { en: string; ar: string }> = {
  github: {
    en: 'In the repository: Settings → Webhooks → Add webhook. Paste the address as the Payload URL, choose Content type "application/json", and under "Let me select individual events" tick Issues, and Pull requests to test those.',
    ar: 'في المستودع: Settings ← Webhooks ← Add webhook. الصق العنوان في Payload URL، واختر Content type ‏"application/json"، ومن "Let me select individual events" اختر Issues، وPull requests لاختبارها.',
  },
  gitlab: {
    en: 'In the project: Settings → Webhooks → Add new webhook. Paste the address as the URL and tick "Issues events" only.',
    ar: 'في المشروع: Settings ← Webhooks ← Add new webhook. الصق العنوان في URL واختر "Issues events" فقط.',
  },
  jira: {
    en: 'In Jira: Settings (⚙) → System → WebHooks → Create a WebHook. Paste the address as the URL and tick Issue "created" and "updated". A Jira administrator can do this.',
    ar: 'في Jira: الإعدادات (⚙) ← System ← WebHooks ← Create a WebHook. الصق العنوان في URL واختر Issue ‏"created" و"updated". يستطيع ذلك مسؤول Jira.',
  },
  linear: {
    en: 'In Linear: Settings → API → Webhooks → New webhook. Paste the address as the URL and tick "Issues".',
    ar: 'في Linear: Settings ← API ← Webhooks ← New webhook. الصق العنوان في URL واختر "Issues".',
  },
};

const byStatus = (kind: Tracker['kind']) => kind === 'jira' || kind === 'linear';

/** Test a ticket automatically when it reaches "ready to test", and post the result back on it. */
export function TicketTests({ projectId, tracker }: { projectId: string; tracker: Tracker }) {
  const toast = useToast();
  const { copy, view } = useCopy();
  const res = useAsync(() => api.ticketTrigger(projectId), [projectId]);
  const saved = res.data?.trigger ?? null;
  const [form, setForm] = useState<Partial<TicketTrigger>>({});
  const [hookUrl, setHookUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  useEffect(() => {
    setForm(saved ?? {});
  }, [saved]);

  const value = (k: 'status' | 'label' | 'testUrl') => form[k] ?? '';
  const ready = !!(value('label').trim() || (byStatus(tracker.kind) && value('status').trim()) || (tracker.kind === 'github' && form.pullRequests));
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };
  const save = (patch: Partial<TicketTrigger> = {}) =>
    run(async () => {
      const status = byStatus(tracker.kind) ? value('status').trim() || null : null;
      const r = await api.saveTicketTrigger(projectId, { ...form, status, label: value('label').trim() || null, ...(value('testUrl').trim() ? { testUrl: value('testUrl').trim() } : {}), ...patch });
      if (r.hookUrl) setHookUrl(r.hookUrl);
      toast(tr('Saved', 'تم الحفظ'));
      res.reload();
    });
  const newAddress = () =>
    run(async () => {
      setHookUrl((await api.newTicketHook(projectId)).hookUrl);
      toast(tr('A new address: the old one no longer works', 'عنوان جديد: لم يعد العنوان القديم يعمل'));
    });
  const remove = () => {
    if (!confirmRemove) return setConfirmRemove(true);
    return run(async () => {
      await api.removeTicketTrigger(projectId);
      setConfirmRemove(false);
      setHookUrl(null);
      setForm({});
      res.reload();
      toast(tr('Automatic ticket tests removed', 'تمت إزالة الاختبار التلقائي للتذاكر'));
    });
  };

  return (
    <section className="stack" style={{ gap: 10, marginTop: 18 }} aria-label={tr('Test tickets automatically', 'اختبر التذاكر تلقائيًا')}>
      <div className="row" style={{ gap: 8 }}>
        <Zap size={15} />
        <b style={{ flex: 1 }}>{tr('Test tickets automatically', 'اختبر التذاكر تلقائيًا')}</b>
        {saved ? <span className={`mini-tag${saved.enabled ? ' hl' : ''}`}>{saved.enabled ? tr('On', 'مفعّل') : tr('Off', 'متوقف')}</span> : null}
      </div>
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>
        {tr(
          'When a ticket reaches your "ready to test" step, Proov reads it, plans checks for what it asks, runs them in a real browser and posts the result on the ticket — what works, what does not, and a link to the full report.',
          'عندما تصل تذكرة إلى مرحلة "جاهزة للاختبار" لديكم، يقرؤها Proov ويخطّط فحوصًا لما تطلبه، ويشغّلها في متصفح حقيقي، ثم ينشر النتيجة على التذكرة — ما يعمل وما لا يعمل ورابط التقرير الكامل.',
        )}
      </p>
      {res.loading && !res.data ? (
        <Skeleton h={90} />
      ) : (
        <form
          className="stack"
          style={{ gap: 10 }}
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready) void save();
          }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
            {byStatus(tracker.kind) ? (
              <label className="field">
                {tr('When the status becomes', 'عندما تصبح الحالة')}
                <input className="input" dir="ltr" maxLength={100} value={value('status')} placeholder="Ready for QA" onChange={(e) => setForm({ ...form, status: e.target.value })} />
              </label>
            ) : null}
            <label className="field">
              {byStatus(tracker.kind) ? tr('Or when it gets the label', 'أو عندما تأخذ الوسم') : tr('When the issue gets the label', 'عندما تأخذ التذكرة الوسم')}
              <input className="input" dir="ltr" maxLength={100} value={value('label')} placeholder="ready-for-qa" onChange={(e) => setForm({ ...form, label: e.target.value })} />
            </label>
            <label className="field">
              {tr('Test on (optional)', 'اختبر على (اختياري)')}
              <input className="input" dir="ltr" maxLength={2000} value={value('testUrl')} placeholder={tr('this site’s address, or a staging one', 'عنوان هذا الموقع أو عنوان staging')} onChange={(e) => setForm({ ...form, testUrl: e.target.value })} />
            </label>
          </div>
          {tracker.kind === 'github' ? (
            <label className="row" style={{ gap: 6 }} title={tr('Proov reads its description and changed files, tests the address above, and comments on it. Drafts wait until they are ready.', 'يقرأ Proov وصفه وملفاته المعدّلة، ويختبر العنوان أعلاه، ويعلّق عليه. تنتظر المسودات حتى تصبح جاهزة.')}>
              <input type="checkbox" checked={form.pullRequests ?? false} onChange={(e) => setForm({ ...form, pullRequests: e.target.checked })} />
              {tr('Also test each pull request when it opens and when it gets new commits', 'اختبر أيضًا كل Pull Request عند فتحه وعند إضافة Commits جديدة إليه')}
            </label>
          ) : null}
          <label className="row" style={{ gap: 6 }}>
            <input type="checkbox" checked={form.commentBack ?? true} onChange={(e) => setForm({ ...form, commentBack: e.target.checked })} />
            {tr('Post the result on the ticket', 'انشر النتيجة على التذكرة')}
          </label>
          <label className="row" style={{ gap: 6 }} title={tr('On a test site Proov may send forms; on a live site it never does.', 'في موقع الاختبار قد يرسل Proov النماذج؛ وفي الموقع الحقيقي لا يفعل ذلك أبدًا.')}>
            <input type="checkbox" checked={form.envType === 'test'} onChange={(e) => setForm({ ...form, envType: e.target.checked ? 'test' : 'production' })} />
            {tr('This address is a test site (forms may be sent)', 'هذا العنوان موقع اختبار (قد تُرسل النماذج)')}
          </label>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            {saved ? (
              <>
                <button type="button" className="btn ghost sm" disabled={busy} onClick={() => void save({ enabled: !saved.enabled })}>
                  {saved.enabled ? tr('Turn off', 'إيقاف') : tr('Turn on', 'تشغيل')}
                </button>
                <button type="button" className="btn ghost sm" disabled={busy} onClick={() => void newAddress()}>
                  <RefreshCw size={13} /> {tr('New webhook address', 'عنوان webhook جديد')}
                </button>
                <button type="button" className="btn ghost sm danger" disabled={busy} onClick={() => void remove()}>
                  <Trash2 size={13} /> {confirmRemove ? tr('Remove?', 'إزالة؟') : tr('Remove', 'إزالة')}
                </button>
              </>
            ) : null}
            <span className="sp" />
            <button className="btn primary" disabled={!ready || busy}>
              {busy ? <Loader2 size={14} className="spin" /> : null} {saved ? tr('Save', 'حفظ') : tr('Turn on automatic tests', 'فعّل الاختبار التلقائي')}
            </button>
          </div>
        </form>
      )}
      {hookUrl ? (
        <div className="panel panel-pad stack" style={{ gap: 8 }} role="status">
          <b>{tr('Add this webhook in your tracker', 'أضف هذا الـ webhook في أداة التتبّع')}</b>
          <div className="row" style={{ gap: 8 }}>
            <code className="code" dir="ltr" style={{ flex: 1, overflowWrap: 'anywhere', fontSize: 12 }}>
              {hookUrl}
            </code>
            <button type="button" className="btn ghost sm" onClick={() => void copy(tr('Webhook address', 'عنوان الـ webhook'), hookUrl)}>
              <Copy size={13} /> {tr('Copy', 'نسخ')}
            </button>
          </div>
          <div className="faint" style={{ fontSize: 12.5 }}>
            {tr(STEPS[tracker.kind].en, STEPS[tracker.kind].ar)}{' '}
            {tr('The address is its own password: it is shown only now. Lost it? Make a new one.', 'العنوان هو كلمة السر نفسها: يظهر الآن فقط. إن فقدته فأنشئ عنوانًا جديدًا.')}
          </div>
        </div>
      ) : saved ? (
        <div className="faint" style={{ fontSize: 12.5 }}>
          {tr('The webhook address was shown when this was turned on. Lost it? Make a new one — the old one stops working.', 'ظهر عنوان الـ webhook عند التفعيل. إن فقدته فأنشئ عنوانًا جديدًا — ويتوقف القديم عن العمل.')}
        </div>
      ) : null}
      {view}
    </section>
  );
}
