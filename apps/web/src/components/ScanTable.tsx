import type { ScanListItem } from '../api.js';
import { ago, duration, shortUrl } from '../format.js';
import { tr } from '../i18n.js';
import { navigate } from '../router.js';
import { Bar, Grade, VerdictBadge } from '../ui.js';

const statusOf = (s: ScanListItem) => (s.status === 'done' ? (s.verdict ?? 'ready-with-risks') : s.status);

export function ScanTable({ scans, compact = false }: { scans: ScanListItem[]; compact?: boolean }) {
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="table">
        <thead>
          <tr>
            <th>{tr('Site', 'الموقع')}</th>
            <th>{tr('Result', 'النتيجة')}</th>
            <th>{tr('Score', 'التقييم')}</th>
            <th>{tr('Bugs', 'الأخطاء')}</th>
            {compact ? null : <th>{tr('Pages', 'الصفحات')}</th>}
            {compact ? null : <th>{tr('Took', 'المدة')}</th>}
            <th style={{ textAlign: 'end' }}>{tr('When', 'الوقت')}</th>
          </tr>
        </thead>
        <tbody>
          {scans.map((s) => {
            const live = s.status === 'running' || s.status === 'queued';
            return (
              <tr key={s.id} className="click" onClick={() => navigate({ name: 'scan', id: s.id, tab: 'overview' })}>
                <td style={{ maxWidth: compact ? 220 : 360 }}>
                  <div className="ellipsis" style={{ fontWeight: 500 }} dir="ltr">
                    {shortUrl(s.target)}
                  </div>
                  {live ? (
                    <div style={{ marginTop: 6, maxWidth: 260 }}>
                      <Bar value={s.progress?.percent ?? 2} color="var(--info)" />
                    </div>
                  ) : s.status === 'failed' ? (
                    <div className="faint ellipsis" style={{ fontSize: 12 }}>
                      {s.error}
                    </div>
                  ) : null}
                </td>
                <td>
                  <VerdictBadge value={statusOf(s)} />
                </td>
                <td>
                  {s.status === 'done' ? (
                    <span className="row num" style={{ gap: 8 }}>
                      <Grade score={s.score} />
                      <span className="muted">{s.score ?? ''}</span>
                    </span>
                  ) : (
                    <span className="faint">—</span>
                  )}
                </td>
                <td className="num">{s.status === 'done' ? s.bugs : <span className="faint">—</span>}</td>
                {compact ? null : (
                  <td className="num muted">{s.pagesTested ?? (live && s.progress?.pagesTotal ? `${s.progress.pagesDone ?? 0}/${s.progress.pagesTotal}` : '—')}</td>
                )}
                {compact ? null : <td className="num muted nowrap">{s.startedAt ? duration(s.startedAt, s.finishedAt) : '—'}</td>}
                <td className="faint nowrap" style={{ textAlign: 'end' }}>
                  {ago(s.createdAt)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function LiveRow({ scan }: { scan: ScanListItem }) {
  const p = scan.progress ?? {};
  return (
    <a className="item click" href={`#/scan/${scan.id}`}>
      <span className="dot live" />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="row">
          <span className="ellipsis" style={{ fontWeight: 500 }} dir="ltr">
            {shortUrl(scan.target)}
          </span>
          <span className="sp" />
          <span className="faint num">{p.percent ?? 0}%</span>
        </div>
        <div className="faint ellipsis" style={{ fontSize: 12, margin: '3px 0 7px' }}>
          {scan.status === 'queued' ? tr('Waiting for a worker…', 'بانتظار خادم فحص متاح…') : p.message}
        </div>
        <Bar value={p.percent ?? 2} color="var(--info)" />
      </div>
    </a>
  );
}
