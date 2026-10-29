import { ClipboardCopy, Terminal, Wifi } from 'lucide-react';
import { useState } from 'react';
import { api, type Evidence } from '../api.js';
import { tr } from '../i18n.js';
import { Skeleton, useAsync, useCopy } from '../ui.js';

/** A request as a cURL command (for reproducing it in a terminal). Quotes are escaped for POSIX shells. */
export function asCurl(e: { url: string; method: string }): string {
  const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
  return `curl -i ${e.method !== 'GET' ? `-X ${e.method} ` : ''}${q(e.url)}`;
}

/** Requests Proov's safe mode blocked on purpose (writes on a live site) — not the site's fault. */
export const blockedBySafeMode = (n: { status: number; failure?: string }) => n.status === 0 && /ERR_BLOCKED_BY_CLIENT|blockedbyclient/i.test(n.failure ?? '');
const isError = (n: { status: number; failure?: string }) => !blockedBySafeMode(n) && (n.status === 0 || n.status >= 400);

const statusColor = (s: number) => (s === 0 || s >= 500 ? 'var(--verdict-not-ready)' : s >= 400 ? 'var(--verdict-risks)' : s >= 300 ? 'var(--info)' : 'var(--verdict-ready)');

/** Console / Network panel for one tested page, with an "only errors" filter (QA.tech-style evidence dock). */
export function EvidenceDock({ pageResultId, focusUrl }: { pageResultId: string; focusUrl?: string }) {
  const ev = useAsync<Evidence>(() => api.evidence(pageResultId), [pageResultId]);
  const [tab, setTab] = useState<'network' | 'console'>('network');
  const [onlyErrors, setOnlyErrors] = useState(true);
  const [q, setQ] = useState(focusUrl ?? '');
  const { copy, view } = useCopy();
  const data = ev.data;
  const net = (data?.network ?? []).filter((n) => (!onlyErrors || isError(n)) && (!q || n.url.includes(q)));
  const blocked = (data?.network ?? []).filter(blockedBySafeMode).length;
  const cons = (data?.console ?? []).filter((c) => !onlyErrors || c.type !== 'warning');
  const netErrors = (data?.network ?? []).filter(isError).length;
  const consErrors = (data?.console ?? []).filter((c) => c.type !== 'warning').length;

  return (
    <div className="panel">
      <div className="row" style={{ padding: '0 10px', borderBottom: '1px solid var(--border)', gap: 0 }}>
        <nav className="tabs" style={{ margin: 0, borderBottom: 0 }}>
          <a className={tab === 'network' ? 'on' : ''} href="#" onClick={(e) => (e.preventDefault(), setTab('network'))}>
            <Wifi size={13} /> {tr('Network', 'الشبكة')} <span className="n">{data?.network.length ?? '…'}</span>
            {netErrors ? <span className="n" style={{ color: 'var(--verdict-not-ready)' }}>{tr(`${netErrors} failed`, `${netErrors} فاشلة`)}</span> : null}
          </a>
          <a className={tab === 'console' ? 'on' : ''} href="#" onClick={(e) => (e.preventDefault(), setTab('console'))}>
            <Terminal size={13} /> {tr('Console', 'وحدة التحكم')} <span className="n">{data?.console.length ?? '…'}</span>
            {consErrors ? <span className="n" style={{ color: 'var(--verdict-not-ready)' }}>{tr(`${consErrors} errors`, `${consErrors} أخطاء`)}</span> : null}
          </a>
        </nav>
        <span className="sp" />
        <label className="row faint" style={{ fontSize: 12, gap: 6 }}>
          <input type="checkbox" checked={onlyErrors} onChange={(e) => setOnlyErrors(e.target.checked)} /> {tr('Only errors', 'الأخطاء فقط')}
        </label>
      </div>
      {ev.loading ? (
        <div className="panel-pad">
          <Skeleton h={80} />
        </div>
      ) : tab === 'network' ? (
        <>
          <div className="row" style={{ padding: '8px 10px', borderBottom: '1px solid var(--hairline)' }}>
            <input className="input mono" style={{ flex: 1, fontSize: 12 }} placeholder={tr('Filter by URL', 'تصفية حسب URL')} value={q} onChange={(e) => setQ(e.target.value)} />
            {blocked ? (
              <span className="faint" style={{ fontSize: 12 }} title={tr('Proov blocks data-changing requests while it clicks through a live site', 'يحظر Proov الطلبات التي تغيّر البيانات أثناء تنقّله في موقع مباشر')}>
                {tr(`${blocked} blocked by Proov's safe mode (not errors)`, `${blocked} محظورة بالوضع الآمن في Proov (ليست أخطاء)`)}
              </span>
            ) : null}
          </div>
          <div style={{ maxHeight: 320, overflow: 'auto' }}>
            {net.length ? (
              <table className="table" style={{ fontSize: 12 }}>
                <thead>
                  <tr>
                    <th>{tr('Status', 'الحالة')}</th>
                    <th>{tr('Method', 'الطريقة')}</th>
                    <th>URL</th>
                    <th>{tr('Type', 'النوع')}</th>
                    <th style={{ textAlign: 'end' }}>{tr('Time', 'الوقت')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {net.map((n, i) => (
                    <tr key={i}>
                      {blockedBySafeMode(n) ? (
                        <td className="mono faint nowrap" title={tr("Proov blocks data-changing requests while it clicks through a live site — not the site's fault", 'يحظر Proov الطلبات التي تغيّر البيانات أثناء تنقّله في موقع مباشر — وليس ذلك خطأ من الموقع')}>
                          {tr('blocked by Proov', 'حظره Proov')}
                        </td>
                      ) : (
                        <td className="mono nowrap" style={{ color: statusColor(n.status), fontWeight: 600 }} title={n.failure}>
                          {n.status || tr('failed', 'فشل')}
                        </td>
                      )}
                      <td className="mono faint">{n.method}</td>
                      <td className="mono" style={{ maxWidth: 360 }}>
                        <div className="ellipsis" dir="ltr" title={n.url}>
                          {n.url}
                        </div>
                      </td>
                      <td className="faint">{n.type}</td>
                      <td className="num faint nowrap" style={{ textAlign: 'end' }}>
                        {n.ms !== null ? `${n.ms} ms` : '—'}
                      </td>
                      <td style={{ textAlign: 'end' }}>
                        <button className="btn ghost sm" title={tr('Copy as cURL', 'نسخ كأمر cURL')} onClick={() => void copy('cURL', asCurl(n))}>
                          <ClipboardCopy size={12} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="empty" style={{ padding: 24 }}>
                {onlyErrors ? tr('No failed requests on this page.', 'لا توجد طلبات فاشلة في هذه الصفحة.') : tr('No requests recorded.', 'لم تُسجَّل أي طلبات.')}
              </div>
            )}
          </div>
        </>
      ) : (
        <div style={{ maxHeight: 360, overflow: 'auto' }}>
          {cons.length ? (
            <div className="list">
              {cons.map((c, i) => (
                <div key={i} className="item mono" style={{ alignItems: 'flex-start', fontSize: 12 }}>
                  <span style={{ color: c.type === 'warning' ? 'var(--verdict-risks)' : 'var(--verdict-not-ready)', minWidth: 70 }}>{c.type === 'pageerror' ? tr('uncaught', 'غير معالَج') : c.type}</span>
                  <span className="faint" style={{ minWidth: 54 }}>
                    {(c.at / 1000).toFixed(1)}s
                  </span>
                  <span style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }} dir="ltr">
                    {c.text}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="empty" style={{ padding: 24 }}>
              {onlyErrors ? tr('No console errors on this page.', 'لا توجد أخطاء في وحدة التحكم في هذه الصفحة.') : tr('Nothing logged.', 'لم يُسجَّل أي شيء.')}
            </div>
          )}
        </div>
      )}
      {view}
    </div>
  );
}
