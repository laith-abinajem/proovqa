import { Braces, Lock } from 'lucide-react';
import { useState } from 'react';
import type { ApiCoverage, ApiEndpoint } from '../api.js';
import { plural, shortUrl } from '../format.js';
import { tr } from '../i18n.js';
import { Empty, Stat } from '../ui.js';

/** Same thresholds as the API check (packages/api-testing): reads 1 s, writes 2 s. */
const slowAfter = (method: string) => (['GET', 'HEAD', 'OPTIONS'].includes(method) ? 1000 : 2000);
const isSlow = (e: ApiEndpoint) => e.p95 !== null && e.p95 > slowAfter(e.method);
const failed = (e: ApiEndpoint) => Object.entries(e.statuses).filter(([s]) => Number(s) >= 400).reduce((n, [, c]) => n + c, 0);
const ms = (v: number | null) => (v === null ? '—' : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${v} ms`);

/** Counts for the tab header. */
function apiCounts(a: ApiCoverage | undefined) {
  const endpoints = a?.endpoints ?? [];
  return { endpoints: endpoints.length, slow: endpoints.filter(isSlow).length, failing: endpoints.filter((e) => failed(e) > 0).length };
}

/** The site's own API description: where it was, what was called, what was not and why. */
function SpecPanel({ spec }: { spec: NonNullable<ApiCoverage['spec']> }) {
  return (
    <div className="panel panel-pad stack" style={{ gap: 8 }}>
      <div className="row" style={{ gap: 8 }}>
        <Braces size={16} />
        <strong>{tr('API description', 'وصف الـ API')}</strong>
        <span className="ellipsis faint" dir="ltr" title={spec.url}>
          {shortUrl(spec.url)}
        </span>
      </div>
      <div className="faint" style={{ fontSize: 13 }}>
        {tr(
          `${plural(spec.operations, 'documented read')}; ${spec.checked} called once each — read-only, without a login — and held to the description. What does not match is in Findings.`,
          `قراءات موثّقة: ${spec.operations}؛ استُدعي منها ${spec.checked} مرة واحدة لكلٍّ — للقراءة فقط ودون تسجيل دخول — وقورنت بالوصف. ما لا يطابقه تجده في النتائج.`,
        )}
      </div>
      {spec.skipped.length ? (
        <ul className="faint" style={{ margin: 0, paddingInlineStart: 18, fontSize: 13 }}>
          {spec.skipped.slice(0, 8).map((x) => (
            <li key={x.path}>
              <span dir="ltr" style={{ fontFamily: 'var(--font-mono)' }}>
                {x.path}
              </span>{' '}
              — {x.reason}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Every API endpoint the site's pages called while Proov tested them. */
export function ApiTab({ api }: { api: ApiCoverage | undefined }) {
  const [open, setOpen] = useState<string | null>(null);
  const endpoints = api?.endpoints ?? [];
  if (!endpoints.length) {
    return (
      <div className="stack" style={{ gap: 14 }}>
        <div className="panel">
          <Empty icon={<Braces size={18} />} title={tr('No API calls seen', 'لم نرصد أي استدعاء API')}>
            {tr(
              'The tested pages did not call the site’s own API (fetch or XHR) while they loaded. Server-rendered sites often have none.',
              'لم تستدعِ الصفحات المفحوصة API الخاص بالموقع (fetch أو XHR) أثناء تحميلها. المواقع التي تُعرض من الخادم غالباً لا تستخدمه.',
            )}
          </Empty>
        </div>
        {api?.spec ? <SpecPanel spec={api.spec} /> : null}
      </div>
    );
  }
  const n = apiCounts(api);
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="panel">
        <div className="grid-cells cols-4">
          <Stat label={tr('Endpoints', 'نقاط النهاية')} value={n.endpoints} hint={tr(`${plural(api!.calls, 'call')} seen`, `رصدنا ${plural(api!.calls, 'call')}`)} />
          <Stat label={tr('Slow', 'بطيئة')} value={n.slow} hint={tr('over 1 s (reads) or 2 s (writes)', 'أكثر من 1 ث (قراءة) أو 2 ث (كتابة)')} tone={n.slow ? 'warn' : undefined} />
          <Stat label={tr('With errors', 'فيها أخطاء')} value={n.failing} hint={tr('answered 4xx or 5xx', 'ردّت بـ 4xx أو 5xx')} tone={n.failing ? 'bad' : undefined} />
          <Stat label={tr('Logged in', 'بعد تسجيل الدخول')} value={endpoints.filter((e) => e.roles.length).length} hint={tr('seen with a test account', 'رُصدت بحساب تجريبي')} />
        </div>
        <div className="faint" style={{ margin: '0 16px 14px', fontSize: 13 }}>
          {api?.spec
            ? tr(
                'Read from what the pages did, plus the documented reads of the site’s API description (below). Problems (slow, failing, leaking, changed since the last scan, not as described) are in Findings.',
                'مأخوذة مما فعلته الصفحات، إضافةً إلى القراءات الموثّقة في وصف الـ API الخاص بالموقع (أدناه). المشكلات (البطء، الفشل، تسريب البيانات، التغيّر منذ الفحص السابق، المخالفة للوصف) تجدها في النتائج.',
              )
            : tr(
                'Read from what the pages did — Proov sends no extra request. Problems (slow, failing, leaking, changed since the last scan) are in Findings.',
                'مأخوذة مما فعلته الصفحات — لا يرسل Proov أي طلب إضافي. المشكلات (البطء، الفشل، تسريب البيانات، التغيّر منذ الفحص السابق) تجدها في النتائج.',
              )}
        </div>
      </div>
      <div className="panel" style={{ overflowX: 'auto' }}>
        <table className="table" style={{ fontSize: 13 }}>
          <thead>
            <tr>
              <th>{tr('Endpoint', 'نقطة النهاية')}</th>
              <th>{tr('Calls', 'الاستدعاءات')}</th>
              <th>{tr('Answers', 'الردود')}</th>
              <th>{tr('Median', 'الوسيط')}</th>
              <th>p95</th>
              <th>{tr('Fields', 'الحقول')}</th>
            </tr>
          </thead>
          <tbody>
            {endpoints.map((e) => {
              const isOpen = open === e.key;
              const fields = Object.keys(e.shape);
              return [
                <tr key={e.key} onClick={() => setOpen(isOpen ? null : e.key)} style={{ cursor: 'pointer' }} aria-expanded={isOpen}>
                  <td style={{ maxWidth: 420 }}>
                    <div className="row" style={{ gap: 6 }}>
                      <span className="badge" style={{ fontFamily: 'var(--font-mono)' }}>
                        {e.method}
                      </span>
                      <span className="ellipsis" style={{ fontFamily: 'var(--font-mono)' }} title={e.path} dir="ltr">
                        {e.path}
                        {e.query.length ? <span className="faint">?{e.query.join('&')}</span> : null}
                      </span>
                      {e.roles.length ? (
                        <span className="badge" title={tr('Seen with a test account', 'رُصدت بحساب تجريبي')}>
                          <Lock size={10} /> {e.roles.join(', ')}
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td>{e.calls}</td>
                  <td className="nowrap">
                    {Object.entries(e.statuses).map(([s, c]) => (
                      <span key={s} className={`badge ${Number(s) >= 500 ? 'v-not-ready' : Number(s) >= 400 ? 'v-ready-with-risks' : ''}`} style={{ marginInlineEnd: 4 }}>
                        {s}
                        {c > 1 ? ` ×${c}` : ''}
                      </span>
                    ))}
                  </td>
                  <td className="nowrap">{ms(e.p50)}</td>
                  <td className="nowrap" style={isSlow(e) ? { color: 'var(--verdict-risks)', fontWeight: 600 } : undefined}>
                    {ms(e.p95)}
                  </td>
                  <td className="faint">{fields.length || '—'}</td>
                </tr>,
                isOpen ? (
                  <tr key={`${e.key}-detail`}>
                    <td colSpan={6} style={{ background: 'var(--bg)' }}>
                      <div className="stack" style={{ gap: 8, padding: '4px 0' }}>
                        <div>
                          <span className="eyebrow">{tr('Example', 'مثال')}</span> <code style={{ wordBreak: 'break-all' }} dir="ltr">{e.sample}</code>
                        </div>
                        <div>
                          <span className="eyebrow">{tr('Called from', 'استُدعيت من')}</span> {e.pages.map((p) => shortUrl(p)).join(' · ')}
                        </div>
                        {fields.length ? (
                          <div className="row wrap" style={{ gap: 4 }}>
                            {fields.map((f) => (
                              <span key={f} className="badge" style={{ fontFamily: 'var(--font-mono)' }} dir="ltr">
                                {f} <span className="faint">{e.shape[f]}</span>
                              </span>
                            ))}
                          </div>
                        ) : (
                          <div className="faint">{tr(`No JSON structure recorded (${e.contentType || 'no content type'}).`, `لم تُسجَّل بنية JSON (${e.contentType || 'بلا نوع محتوى'}).`)}</div>
                        )}
                      </div>
                    </td>
                  </tr>
                ) : null,
              ];
            })}
          </tbody>
        </table>
      </div>
      {api?.spec ? <SpecPanel spec={api.spec} /> : null}
    </div>
  );
}
