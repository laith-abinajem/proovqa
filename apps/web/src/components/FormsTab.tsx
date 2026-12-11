import { AlertTriangle, CheckCircle2, CircleHelp, Loader2, Lock, Send, Smartphone, SquarePen, Trash2, XCircle } from 'lucide-react';
import { useState } from 'react';
import { api, type CreatedRecord, type FormReport, type FormsCoverage } from '../api.js';
import { arText, plural, shortUrl } from '../format.js';
import { currentLang, tr } from '../i18n.js';
import { Empty, Stat, useToast } from '../ui.js';
import { useShotViewer, type Shot } from './ShotViewer.js';

const KIND: Record<FormReport['kind'], string> = {
  get search() { return tr('search', 'بحث'); },
  get login() { return tr('login', 'تسجيل دخول'); },
  get account() { return tr('account', 'حساب'); },
  get payment() { return tr('payment', 'دفع'); },
  get newsletter() { return tr('newsletter', 'نشرة بريدية'); },
  get data() { return tr('form', 'نموذج'); },
};

const CLEANUP: Record<NonNullable<CreatedRecord['cleanup']>['result'], { label: string; tone: string }> = {
  deleted: { get label() { return tr('deleted', 'حُذف'); }, tone: 'v-ready' },
  gone: { get label() { return tr('already gone', 'محذوف مسبقًا'); }, tone: 'v-ready' },
  kept: { get label() { return tr('remove by hand', 'يُحذف يدويًا'); }, tone: 'v-ready-with-risks' },
  failed: { get label() { return tr('could not delete', 'تعذّر الحذف'); }, tone: 'v-not-ready' },
};

const RESULT = {
  ok: { icon: <CheckCircle2 size={14} color="var(--verdict-ready)" />, get label() { return tr('as expected', 'كما هو متوقع'); } },
  bug: { icon: <XCircle size={14} color="var(--verdict-not-ready)" />, get label() { return tr('bug', 'خطأ'); } },
  review: { icon: <CircleHelp size={14} color="var(--verdict-risks)" />, get label() { return tr('needs review', 'يحتاج مراجعة'); } },
} as const;

/** Counts for the Summary and the tab header. */
export function formCounts(f: FormsCoverage | undefined) {
  const cases = (f?.reports ?? []).flatMap((r) => r.cases);
  return { bugs: cases.filter((c) => c.result === 'bug').length, review: cases.filter((c) => c.result === 'review').length, cases: cases.length };
}

/** Every form Proov found, and what each test case did. */
/** Answer codes in a short list: "201, 201, 500" (— for none). */
const answers = (sts: (number | null)[]) => (sts.length ? sts.map((x) => (x === null ? '—' : String(x))).join(', ') : '—');

export function FormsTab({ forms: initial, scanId }: { forms: FormsCoverage | undefined; scanId: string }) {
  const [forms, setForms] = useState(initial);
  const [cleaning, setCleaning] = useState(false);
  const toast = useToast();
  const viewer = useShotViewer();
  const reports = forms?.reports ?? [];
  const records = reports.flatMap((r) => r.records ?? []);
  const left = records.filter((x) => x.cleanup?.result !== 'deleted' && x.cleanup?.result !== 'gone').length;
  const clean = async () => {
    setCleaning(true);
    try {
      const r = await api.cleanupScan(scanId);
      setForms((f) => (f ? { ...f, reports: r.reports, cleanup: r.summary } : f));
      toast(tr(`${r.summary.deleted} deleted · ${r.summary.kept + r.summary.failed} to remove by hand`, `حُذف ${r.summary.deleted} · ${r.summary.kept + r.summary.failed} للحذف يدويًا`));
    } catch (e) {
      toast(tr(`Could not delete: ${(e as Error).message}`, `تعذّر الحذف: ${(e as Error).message}`));
    } finally {
      setCleaning(false);
    }
  };
  const [open, setOpen] = useState<number | null>(reports.findIndex((r) => r.cases.some((c) => c.result === 'bug')) >= 0 ? reports.findIndex((r) => r.cases.some((c) => c.result === 'bug')) : 0);
  if (!forms || !reports.length) {
    return (
      <div className="panel">
        <Empty icon={<SquarePen size={18} />} title={tr('No forms on the tested pages', 'لا توجد نماذج في الصفحات المختبَرة')}>
          {tr('Forms are tested on every page Proov tests in a browser, including the pages behind a test login.', 'تُختبر النماذج في كل صفحة يختبرها Proov في المتصفح، بما فيها الصفحات التي تتطلب تسجيل دخول تجريبي.')}
        </Empty>
      </div>
    );
  }
  const n = formCounts(forms);
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="panel">
        <div className="grid-cells cols-4">
          <Stat label={tr('Forms', 'النماذج')} value={forms.found} hint={tr(`${forms.tested} tested`, `اختُبر ${forms.tested}`)} />
          <Stat label={tr('Test cases', 'حالات الاختبار')} value={n.cases} hint={tr('empty, required, wrong values, Arabic, correct entry', 'فارغ، إلزامي، قيم خاطئة، عربي، إدخال صحيح')} />
          <Stat label={tr('Problems', 'المشكلات')} value={n.bugs} hint={tr(`${n.review} need review`, `${n.review} بحاجة إلى مراجعة`)} tone={n.bugs ? 'bad' : undefined} />
          <Stat label={tr('Sent to the site', 'أُرسل إلى الموقع')} value={forms.submitted ? forms.created : tr('off', 'متوقف')} hint={forms.submitted ? tr('test records created', 'سجلات اختبار أُنشئت') : tr('nothing reached the site', 'لم يصل شيء إلى الموقع')} />
        </div>
        {!forms.submitted ? (
          <div className="callout info" style={{ margin: 12 }}>
            {tr(
              'Sending was off: Proov filled every form and checked what the page does, and stopped every request before it reached the site. Run again with',
              'كان الإرسال متوقفًا: ملأ Proov كل نموذج وتحقق مما تفعله الصفحة، وأوقف كل طلب قبل وصوله إلى الموقع. أعد التشغيل مع تفعيل',
            )}{' '}
            <b>{tr('Submit forms with test data', 'إرسال النماذج ببيانات اختبار')}</b>{' '}
            {tr('to test what the server accepts — it creates test records marked “Proov test”.', 'لاختبار ما يقبله الخادم — سيُنشئ ذلك سجلات اختبار مُعلَّمة بـ “Proov test”.')}
          </div>
        ) : forms.created ? (
          <div className="callout row wrap" style={{ margin: 12, gap: 10 }}>
            <span style={{ flex: '1 1 340px' }}>
              {tr(
                `${plural(forms.created, 'test record')} created on the site (names “Proov Test”, messages marked “[QA TEST — please ignore]”).`,
                `سجلات اختبار أُنشئت على الموقع: ${forms.created} (الأسماء “Proov Test”، والرسائل مُعلَّمة بـ “[QA TEST — please ignore]”).`,
              )}{' '}
              {forms.cleanup
                ? tr(
                    `Cleanup: ${forms.cleanup.deleted + forms.cleanup.gone} removed, ${forms.cleanup.kept + forms.cleanup.failed} to remove by hand — each form below says which and how to find it.`,
                    `التنظيف: حُذف ${forms.cleanup.deleted + forms.cleanup.gone}، و${forms.cleanup.kept + forms.cleanup.failed} للحذف يدويًا — يوضح كل نموذج أدناه أيها وكيف تجده.`,
                  )
                : tr(
                    'Proov deletes the ones whose address the site gave, after reading each back and seeing its own test data; the rest are listed for you.',
                    'يحذف Proov السجلات التي أعطى الموقع عنوانها، بعد قراءة كل منها والتأكد من أنها تحمل بيانات الاختبار الخاصة به؛ أما البقية فمُدرجة لك أدناه.',
                  )}
            </span>
            {records.length && left ? (
              <button type="button" className="btn sm" onClick={() => void clean()} disabled={cleaning}>
                {cleaning ? <Loader2 size={13} className="spin" /> : <Trash2 size={13} />} {tr('Delete test records', 'حذف سجلات الاختبار')}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {reports.map((r, i) => {
        const bugs = r.cases.filter((c) => c.result === 'bug').length;
        const review = r.cases.filter((c) => c.result === 'review').length;
        const isOpen = open === i;
        const title = tr(`“${r.submitLabel || KIND[r.kind]}” on ${shortUrl(r.pageUrl)}`, `“${r.submitLabel || KIND[r.kind]}” في ${shortUrl(r.pageUrl)}`);
        const shots: Shot[] = [];
        const shotAt = r.cases.map((c) => {
          if (!c.shotKey) return -1;
          shots.push({
            src: `/artifacts/${c.shotKey}`,
            alt: tr(`The form with the entry for "${c.name}"`, `النموذج مع إدخال الحالة "${c.nameAr ?? c.name}"`),
            caption: (
              <span className="stack" style={{ gap: 4 }}>
                <span className="row" style={{ gap: 6 }}>
                  {RESULT[c.result].icon} <b dir="auto">{tr(c.name, c.nameAr ?? c.name)}</b> <span className="faint">· {RESULT[c.result].label}</span>
                </span>
                <span className="faint" dir="auto">
                  {title}
                </span>
              </span>
            ),
          });
          return shots.length - 1;
        });
        return (
          <div key={i} className="panel">
            <button className="panel-head" style={{ width: '100%', background: 'none', border: 0, textAlign: 'start', cursor: 'pointer', color: 'inherit' }} onClick={() => setOpen(isOpen ? null : i)} aria-expanded={isOpen}>
              <SquarePen size={14} />
              <span className="title ellipsis">{title}</span>
              <span className="badge">{KIND[r.kind]}</span>
              {r.role ? (
                <span className="badge">
                  <Lock size={10} /> {r.role}
                </span>
              ) : null}
              {r.openedWith ? <span className="badge">{tr(`opens with “${r.openedWith}”`, `يُفتح عبر “${r.openedWith}”`)}</span> : null}
              <span className="sp" />
              {!r.tested ? <span className="badge">{tr('not tested', 'لم يُختبر')}</span> : bugs ? <span className="badge v-not-ready">{tr(plural(bugs, 'problem'), `مشكلات: ${bugs}`)}</span> : review ? <span className="badge v-ready-with-risks">{tr(`${review} to review`, `للمراجعة: ${review}`)}</span> : <span className="badge v-ready">{tr('all as expected', 'الكل كما هو متوقع')}</span>}
              {r.phone && r.phone.result !== 'not-found' ? (
                <span
                  className={`badge${r.phone.result === 'problem' ? ' v-not-ready' : ''}`}
                  title={tr('Also opened on a phone: the on-screen keyboard over each field, and the correct entry once more (not sent)', 'فُتح أيضاً على هاتف: لوحة المفاتيح فوق كل حقل، والإدخال الصحيح مرة أخرى (دون إرسال)')}
                >
                  <Smartphone size={10} /> {r.phone.result === 'ok' ? tr('works on a phone', 'يعمل على الهاتف') : tr('phone problem', 'مشكلة على الهاتف')}
                </span>
              ) : null}
              {r.created ? (
                <span className="badge" title={tr('Test records this form created on the site', 'سجلات الاختبار التي أنشأها هذا النموذج على الموقع')}>
                  <Send size={10} /> {tr(`${r.created} sent`, `أُرسل ${r.created}`)}
                </span>
              ) : null}
            </button>
            {isOpen ? (
              <div className="panel-pad stack" style={{ gap: 12, borderTop: '1px solid var(--border)' }}>
                <div className="row wrap" style={{ gap: 6 }}>
                  {r.fields.map((f, k) => (
                    <span key={k} className="badge" title={f.type}>
                      {f.label || f.type}
                      {f.required ? <b style={{ color: 'var(--verdict-not-ready)' }}> *</b> : null}
                      <span className="faint"> · {f.type}</span>
                    </span>
                  ))}
                </div>
                {r.note ? (
                  <div className="faint row" style={{ gap: 6, fontSize: 13 }}>
                    <AlertTriangle size={13} /> {currentLang() === 'ar' && r.noteAr ? <span dir="rtl">{arText(r.noteAr)}</span> : <span dir="auto">{r.note}</span>}
                  </div>
                ) : null}
                {r.together ? (
                  <div className="faint" style={{ fontSize: 13 }} dir="auto">
                    <b>{tr('Several users saving at once', 'عدة مستخدمين يحفظون في وقت واحد')}:</b>{' '}
                    {tr(
                      `in a row ${answers(r.together.inARow)} · ${r.together.sessions} at the same moment ${r.together.atOnce.map(answers).join(' · then ')} · double click ${answers(r.together.doubleClick)}`,
                      `بالتتابع ${answers(r.together.inARow)} · ${r.together.sessions} في اللحظة نفسها ${r.together.atOnce.map(answers).join(' · ثم ')} · نقر مزدوج ${answers(r.together.doubleClick)}`,
                    )}
                  </div>
                ) : null}
                {r.rateLimit ? (
                  <div className="faint" style={{ fontSize: 13 }} dir="auto">
                    <b>{tr('Rate limit', 'حد المحاولات')}:</b>{' '}
                    {r.rateLimit.protection
                      ? tr(`limited — ${r.rateLimit.protection}`, `محدودة — ${r.rateLimit.protection}`)
                      : tr(
                          `${r.rateLimit.attempts} ${r.rateLimit.kind === 'login' ? 'wrong logins' : 'reset requests'} in ${r.rateLimit.seconds} s, none limited`,
                          `${r.rateLimit.attempts} ${r.rateLimit.kind === 'login' ? 'محاولة دخول خاطئة' : 'طلب استعادة'} خلال ${r.rateLimit.seconds} ثانية، دون أي حد`,
                        )}
                  </div>
                ) : null}
                {r.cases.length ? (
                  <div style={{ overflowX: 'auto' }}>
                    <table className="table" style={{ fontSize: 13 }}>
                      <thead>
                        <tr>
                          <th>{tr('Case', 'الحالة')}</th>
                          <th>{tr('Entered', 'المُدخَل')}</th>
                          <th>{tr('Should be', 'المتوقع')}</th>
                          <th>{tr('Result', 'النتيجة')}</th>
                          <th>{tr('What happened', 'ما الذي حدث')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {r.cases.map((c, k) => (
                          <tr key={k}>
                            <td style={{ fontWeight: 500, minWidth: 150, maxWidth: 230 }} dir="auto">
                              {tr(c.name, c.nameAr ?? c.name)}
                            </td>
                            <td className="faint" style={{ maxWidth: 200 }}>
                              <div className="ellipsis" title={c.entered} dir="auto">
                                {c.entered}
                              </div>
                            </td>
                            <td className="nowrap faint">{c.expected === 'stopped' ? tr('stopped', 'يُرفض') : tr('accepted', 'يُقبل')}</td>
                            <td className="nowrap">
                              <span className="row" style={{ gap: 5 }}>
                                {RESULT[c.result].icon} {RESULT[c.result].label}
                              </span>
                            </td>
                            <td style={{ minWidth: 280 }}>
                              {currentLang() === 'ar' && c.detailAr ? <span dir="rtl">{arText(c.detailAr)}</span> : <span dir="auto">{c.detail}</span>}
                              {c.sent ? (
                                <span className="badge" style={{ marginInlineStart: 6 }}>
                                  {tr('sent', 'أُرسل')}{c.status ? ` · HTTP ${c.status}` : ''}
                                </span>
                              ) : null}
                              {c.shotKey ? (
                                <button type="button" className="shot-frame case-shot" onClick={() => viewer.show(shots, shotAt[k] ?? 0)} title={tr('View larger', 'عرض أكبر')}>
                                  <img src={`/artifacts/${c.shotKey}`} alt={tr(`The form with the entry for "${c.name}"`, `النموذج مع إدخال الحالة "${c.nameAr ?? c.name}"`)} loading="lazy" />
                                </button>
                              ) : null}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
                {r.records?.length ? (
                  <div>
                    <div className="eyebrow" style={{ marginBottom: 6 }}>
                      {tr('Test records this form created', 'سجلات الاختبار التي أنشأها هذا النموذج')}
                    </div>
                    <div className="stack" style={{ gap: 4, fontSize: 13 }}>
                      {r.records.map((x, k) => (
                        <div key={k} className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
                          <span className={`badge ${x.cleanup ? CLEANUP[x.cleanup.result].tone : ''}`}>{x.cleanup ? CLEANUP[x.cleanup.result].label : tr('on the site', 'على الموقع')}</span>
                          <span>
                            <b>{x.case}</b> <span className="faint">· {x.resource ? shortUrl(x.resource) : tr('no address given', 'دون عنوان')}</span>
                            {x.cleanup ? <div className="faint">{x.cleanup.detail}</div> : null}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
                {r.shotKey ? (
                  <div>
                    <div className="eyebrow" style={{ marginBottom: 6 }}>
                      {tr('After the correct entry', 'بعد الإدخال الصحيح')}
                    </div>
                    <div className="shot-frame" style={{ maxHeight: 360, overflow: 'auto' }}>
                      <img src={`/artifacts/${r.shotKey}`} alt={tr('The page after sending the correct entry', 'الصفحة بعد إرسال الإدخال الصحيح')} loading="lazy" />
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
      {viewer.view}
    </div>
  );
}
