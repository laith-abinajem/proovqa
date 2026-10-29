import { Lock, Users } from 'lucide-react';
import type { ConcurrencyReport } from '../api.js';
import { plural } from '../format.js';
import { tr } from '../i18n.js';
import { Empty, Stat } from '../ui.js';

const ms = (v: number | null) => (v === null ? '—' : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${v} ms`);

/** Many users at once: logins together, then the key pages and API reads in parallel bursts. */
export function LoadTab({ report }: { report: ConcurrencyReport | undefined }) {
  if (!report) {
    return (
      <div className="panel">
        <Empty icon={<Users size={18} />} title={tr('Not run in this scan', 'لم يُشغَّل في هذا الفحص')}>
          {tr('Pick', 'اختر')} <b>{tr('Many users at once', 'عدة مستخدمين في وقت واحد')}</b>{' '}
          {tr(
            'in the scan box (verified sites). Several sessions per test account and as visitors log in together, then load the key pages and repeat the site’s own API reads at the same time — reads only, capped, and it stops as soon as the site starts failing or refusing.',
            'في مربع الفحص (للمواقع الموثّقة). تسجّل عدة جلسات الدخول معاً لكل حساب تجريبي وكزوار، ثم تفتح الصفحات الأساسية وتكرر قراءات API الخاصة بالموقع في الوقت نفسه — قراءة فقط وبحدّ أقصى، ويتوقف الاختبار فور أن يبدأ الموقع بالفشل أو الرفض.',
          )}
        </Empty>
      </div>
    );
  }
  const failing = report.targets.filter((t) => Object.keys(t.load.errors).length);
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="panel">
        <div className="grid-cells cols-4">
          <Stat label={tr('Users at once', 'مستخدمون في وقت واحد')} value={report.sessions} hint={tr(`${plural(report.rounds, 'round')} of bursts`, `${plural(report.rounds, 'round')} من الطلبات المتزامنة`)} />
          <Stat label={tr('Requests', 'الطلبات')} value={report.requests} hint={tr(`at most ${report.rps} per second`, `بحدّ أقصى ${report.rps} في الثانية`)} />
          <Stat label={tr('Failing together', 'تفشل معاً')} value={failing.length} hint={tr('worked alone, failed together', 'تعمل منفردة وتفشل معاً')} tone={failing.length ? 'bad' : undefined} />
          <Stat label={tr('Took', 'المدة')} value={ms(report.durationMs)} hint={tr(`${report.targets.length} pages and endpoints`, `${report.targets.length} بين صفحة ونقطة نهاية`)} />
        </div>
        {report.stopped ? (
          <div className="callout info" style={{ margin: 12 }}>
            {tr('Stopped early:', 'توقّف مبكراً:')} {report.stopped}
          </div>
        ) : null}
      </div>

      {report.logins.length ? (
        <div className="panel">
          <div className="panel-head">
            <Lock size={14} /> <span className="title">{tr('Logging in at the same time', 'تسجيل الدخول في الوقت نفسه')}</span>
          </div>
          <table className="table" style={{ fontSize: 13 }}>
            <thead>
              <tr>
                <th>{tr('Account', 'الحساب')}</th>
                <th>{tr('Logins', 'مرات الدخول')}</th>
                <th>{tr('Worked', 'نجح')}</th>
                <th>{tr('Median', 'الوسيط')}</th>
                <th>{tr('Slowest', 'الأبطأ')}</th>
                <th>{tr('Still logged in after all', 'ما زال مسجّلاً بعد الانتهاء')}</th>
              </tr>
            </thead>
            <tbody>
              {report.logins.map((l) => (
                <tr key={l.role}>
                  <td style={{ fontWeight: 500 }}>{l.role}</td>
                  <td>{l.mode === 'parallel' ? tr(`${l.attempted} at once`, `${l.attempted} معاً`) : tr(`1 login, used in ${l.attempted} places`, `دخول واحد مشترك بين ${l.attempted}`)}</td>
                  <td style={l.ok < l.attempted ? { color: 'var(--verdict-not-ready)', fontWeight: 600 } : undefined}>
                    {tr(`${l.ok} of ${l.attempted}`, `${l.ok} من ${l.attempted}`)}
                  </td>
                  <td>{ms(l.p50)}</td>
                  <td>{ms(l.p95)}</td>
                  <td style={l.stillLoggedIn < l.ok ? { color: 'var(--verdict-risks)', fontWeight: 600 } : undefined}>
                    {tr(`${l.stillLoggedIn} of ${l.ok}`, `${l.stillLoggedIn} من ${l.ok}`)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {report.logins.some((l) => l.mode === 'shared') ? (
            <div className="faint" style={{ margin: '0 16px 12px', fontSize: 13 }}>
              {tr(
                'Accounts with two-step login, email codes or a pasted session log in once and share it — a code cannot be used several times at once.',
                'الحسابات التي تستخدم التحقق بخطوتين أو رموز البريد أو جلسة ملصقة تسجّل الدخول مرة واحدة وتتشاركها — لا يمكن استخدام الرمز نفسه عدة مرات في الوقت ذاته.',
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="panel" style={{ overflowX: 'auto' }}>
        <table className="table" style={{ fontSize: 13 }}>
          <thead>
            <tr>
              <th>{tr('Page or endpoint', 'الصفحة أو نقطة النهاية')}</th>
              <th>{tr('Alone', 'منفرداً')}</th>
              <th>{tr('Together: median', 'معاً: الوسيط')}</th>
              <th>{tr('Together: slowest 5%', 'معاً: أبطأ 5%')}</th>
              <th>{tr('Worked', 'نجح')}</th>
              <th>{tr('Errors', 'الأخطاء')}</th>
            </tr>
          </thead>
          <tbody>
            {report.targets.map((t) => {
              const errors = Object.entries(t.load.errors);
              const slow = t.load.p95 !== null && t.load.p95 > 1000 && t.load.p95 > Math.max(3 * t.base.ms, t.base.ms + 1000);
              return (
                <tr key={`${t.role ?? ''} ${t.url}`}>
                  <td style={{ maxWidth: 380 }}>
                    <div className="row" style={{ gap: 6 }}>
                      <span className="badge">{t.kind === 'api' ? 'API' : tr('page', 'صفحة')}</span>
                      <span className="ellipsis" style={{ fontFamily: 'var(--font-mono)' }} title={t.url} dir="ltr">
                        {t.label}
                      </span>
                      {t.role ? (
                        <span className="badge">
                          <Lock size={10} /> {t.role}
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td className="nowrap">
                    {ms(t.base.ms)} <span className="faint">· {t.base.status || tr('no answer', 'لا استجابة')}</span>
                  </td>
                  <td className="nowrap">{t.load.requests ? ms(t.load.p50) : <span className="faint">{tr('not tested (failed alone)', 'لم يُختبر (فشل منفرداً)')}</span>}</td>
                  <td className="nowrap" style={slow ? { color: 'var(--verdict-risks)', fontWeight: 600 } : undefined}>
                    {t.load.requests ? ms(t.load.p95) : ''}
                  </td>
                  <td className="nowrap">{t.load.requests ? tr(`${t.load.ok} of ${t.load.requests}`, `${t.load.ok} من ${t.load.requests}`) : ''}</td>
                  <td className="nowrap">
                    {errors.map(([k, c]) => (
                      <span key={k} className={`badge ${k === '429' || k === '503' ? 'v-ready-with-risks' : 'v-not-ready'}`} style={{ marginInlineEnd: 4 }}>
                        {k} ×{c}
                      </span>
                    ))}
                    {t.load.loggedOut ? (
                      <span className="badge v-ready-with-risks" title={tr('Got the login page or 401 / 403: the session had ended. Not counted as a failure.', 'وصلت صفحة الدخول أو 401 / 403: انتهت الجلسة. لا تُحسب فشلاً.')}>
                        {tr(`session ended ×${t.load.loggedOut}`, `انتهت الجلسة ×${t.load.loggedOut}`)}
                      </span>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
