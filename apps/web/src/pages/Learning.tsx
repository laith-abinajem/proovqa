import { BookOpen, Bug, Sparkles, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { TopBar } from '../App.js';
import { api, type LearnedLesson, type LearnedLessons, type MissedReport, type Pattern, type Severity } from '../api.js';
import { CATEGORY_LABEL, dateText } from '../format.js';
import { tr } from '../i18n.js';
import { Empty, SeverityTag, Skeleton, Stat, useAsync, useToast } from '../ui.js';

type Settle = 'accepted' | 'rejected';
const areaText = (a: string) => a.replace(/-/g, ' ');

/** Learned lessons as a table; founders get Keep / Drop on the ones the AI was unsure about. */
function LessonTable({ rows, onSettle, busy }: { rows: LearnedLesson[]; onSettle?: ((id: string, status: Settle) => void) | undefined; busy: string | null }) {
  return (
    <table className="table">
      <thead>
        <tr>
          <th>{tr('Lesson — and how to check it', 'الدرس — وكيف يُفحص')}</th>
          <th>{tr('Area', 'المجال')}</th>
          <th>{tr('Severity', 'الخطورة')}</th>
          <th>{tr('Seen', 'مرات الرصد')}</th>
          {onSettle ? <th /> : null}
        </tr>
      </thead>
      <tbody>
        {rows.map((l) => (
          <tr key={l.id}>
            <td dir="auto">
              {l.title}
              <div className="faint" style={{ fontSize: 12 }}>
                {l.how}
              </div>
            </td>
            <td className="muted">{areaText(l.area)}</td>
            <td>{/^S[1-4]$/.test(l.severity) ? <SeverityTag value={l.severity as Severity} /> : null}</td>
            <td className="num">{l.seen}</td>
            {onSettle ? (
              <td style={{ whiteSpace: 'nowrap' }}>
                <button className="btn sm primary" disabled={busy === l.id} onClick={() => onSettle(l.id, 'accepted')}>
                  {tr('Keep', 'احتفظ')}
                </button>{' '}
                <button className="btn ghost sm" disabled={busy === l.id} onClick={() => onSettle(l.id, 'rejected')}>
                  {tr('Drop', 'استبعد')}
                </button>
              </td>
            ) : null}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Learning() {
  const res = useAsync<Pattern[]>(() => api.patterns(), []);
  const missed = useAsync<MissedReport[]>(() => api.missed(), []);
  const learned = useAsync<LearnedLessons>(() => api.lessons(), []);
  const [settling, setSettling] = useState<string | null>(null);
  const toast = useToast();
  const kept = learned.data?.lessons.filter((l) => l.status === 'accepted') ?? [];
  const unsure = learned.data?.lessons.filter((l) => l.status === 'pending') ?? [];
  const settle = (id: string, status: Settle) => {
    setSettling(id);
    void api.settleLesson(id, status).then(
      () => {
        setSettling(null);
        learned.reload();
      },
      (e: unknown) => {
        setSettling(null);
        toast((e as Error).message, true);
      },
    );
  };
  const rows = res.data ?? [];
  const confirmed = rows.reduce((n, r) => n + r.approved, 0);
  const rejected = rows.reduce((n, r) => n + r.rejected, 0);
  return (
    <>
      <TopBar crumbs={[{ label: tr('Learning', 'التعلّم') }]} />
      <div className="content">
        <div className="page-head">
          <div>
            <h1>{tr('What Proov has learned', 'ما تعلّمه Proov')}</h1>
            <div className="sub">{tr('The issues found on your sites, and how often Proov finds each across every site it tests. Each “Not a bug” you mark makes the rule more careful; each accepted finding confirms it.', 'المشكلات التي وُجدت في مواقعك، وكم مرة يجد Proov كلًّا منها في كل المواقع التي يختبرها. كل نتيجة تضع عليها «ليس خطأ» تجعل القاعدة أكثر حذرًا، وكل نتيجة مقبولة تؤكدها.')}</div>
          </div>
        </div>
        {learned.data?.founder && unsure.length ? (
          <div className="panel" style={{ marginBottom: 16 }}>
            <div className="panel-head">
              <b>{tr('Needs you', 'بانتظارك')}</b>
              <span className="sub">{tr('Lessons the AI was unsure about. Keep a good one and every scan uses it; drop one and it is not suggested again. Only founders see this.', 'دروس لم يحسمها الذكاء الاصطناعي. احتفظ بالجيّد ليستخدمه كل فحص، واستبعد غيره فلا يُقترح مجددًا. يراه المؤسسون فقط.')}</span>
            </div>
            <LessonTable rows={unsure} onSettle={settle} busy={settling} />
          </div>
        ) : null}
        <div className="panel" style={{ marginBottom: 16 }}>
          <div className="panel-head">
            <b>{tr('Lessons learned from scans', 'دروس تعلّمها من الفحوصات')}</b>
            <span className="sub">{tr('Anonymous lessons Proov took from bugs it confirmed. Each report lists the ones that fit the site under "Also worth checking".', 'دروس مجهولة المصدر أخذها Proov من أخطاء أكّدها. يعرض كل تقرير ما يناسب الموقع منها تحت «يستحق الفحص أيضاً».')}</span>
          </div>
          {learned.loading ? (
            <div className="panel-pad">
              <Skeleton h={80} />
            </div>
          ) : kept.length ? (
            <LessonTable rows={kept} busy={null} />
          ) : (
            <Empty icon={<BookOpen size={18} />} title={tr('No lessons yet', 'لا دروس بعد')}>
              {tr('Lessons appear after scans confirm real bugs, when an AI key is set.', 'تظهر الدروس بعد أن تؤكد الفحوصات أخطاءً حقيقية، عند ضبط مفتاح الذكاء الاصطناعي.')}
            </Empty>
          )}
        </div>
        <div className="panel" style={{ marginBottom: 16 }}>
          <div className="grid-cells cols-3">
            <Stat label={tr('Issue types seen', 'أنواع المشكلات المرصودة')} value={rows.length} />
            <Stat label={tr('Confirmed by people', 'أكدها المراجعون')} value={confirmed} hint={tr("accepted risk or won't fix", 'خطر مقبول أو لن تُصلح')} />
            <Stat label={tr('Rejected by people', 'رفضها المراجعون')} value={rejected} hint={tr('marked not a bug', 'وُسمت بأنها ليست خطأ')} />
          </div>
        </div>
        <div className="panel">
          {res.loading ? (
            <div className="panel-pad">
              <Skeleton h={120} />
            </div>
          ) : rows.length ? (
            <table className="table">
              <thead>
                <tr>
                  <th>{tr('Issue', 'المشكلة')}</th>
                  <th>{tr('Area', 'المجال')}</th>
                  <th>{tr('Severity', 'الخطورة')}</th>
                  <th>{tr('Sites', 'المواقع')}</th>
                  <th>{tr('Times found', 'مرات الرصد')}</th>
                  <th>{tr('Confirmed / rejected', 'مؤكدة / مرفوضة')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.ruleId}>
                    <td>
                      {r.title}
                      <div className="mono faint" style={{ fontSize: 11.5 }} dir="ltr">
                        {r.ruleId}
                      </div>
                    </td>
                    <td className="muted">{CATEGORY_LABEL[r.category] ?? r.category}</td>
                    <td>
                      <SeverityTag value={r.severity} />
                    </td>
                    <td className="num">{r.sitesSeen}</td>
                    <td className="num">{r.occurrences}</td>
                    <td className="num muted">
                      {r.approved} / {r.rejected}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty icon={<Sparkles size={18} />} title={tr('Nothing learned yet', 'لا يوجد ما تعلّمه بعد')}>
              {tr('Run a few scans — the issues they find appear here, with how often Proov sees each on other sites.', 'شغّل بعض الفحوصات — ستظهر هنا المشكلات التي تجدها، مع عدد مرات رصد Proov لكل منها في مواقع أخرى.')}
            </Empty>
          )}
        </div>
        <div className="panel" style={{ marginTop: 16 }}>
          <div className="panel-head">
            <b>{tr('Bugs Proov missed', 'أخطاء فاتت Proov')}</b>
            <span className="sub">{tr('Reported from a scan ("Missed a bug?"). They stay in your organization and teach Proov what to look for.', 'أُبلغ عنها من فحص ("فاتنا خطأ؟"). تبقى داخل مؤسستك وتعلّم Proov ما يبحث عنه.')}</span>
          </div>
          {missed.loading ? (
            <div className="panel-pad">
              <Skeleton h={60} />
            </div>
          ) : missed.data?.length ? (
            <table className="table">
              <tbody>
                {missed.data.map((m) => (
                  <tr key={m.id}>
                    <td dir="auto">
                      {m.description}
                      <div className="faint" style={{ fontSize: 12 }} dir="ltr">
                        {[m.pageUrl ?? m.site, dateText(m.createdAt)].filter(Boolean).join(' · ')}
                      </div>
                    </td>
                    <td style={{ width: 40 }}>
                      <button
                        className="btn ghost icon"
                        aria-label={tr('Delete', 'حذف')}
                        onClick={() =>
                          void api.deleteMissed(m.id).then(
                            () => missed.reload(),
                            (e: unknown) => toast((e as Error).message, true),
                          )
                        }
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty icon={<Bug size={18} />} title={tr('Nothing reported yet', 'لم يُبلَّغ عن شيء بعد')}>
              {tr('If you find a bug a scan did not report, open the scan and press "Missed a bug?".', 'إن وجدت خطأ لم يذكره فحص، افتح الفحص واضغط "فاتنا خطأ؟".')}
            </Empty>
          )}
        </div>
      </div>
    </>
  );
}
