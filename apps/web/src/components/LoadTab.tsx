import { Lock, Users } from 'lucide-react';
import type { ConcurrencyReport } from '../api.js';
import { plural } from '../format.js';
import { Empty, Stat } from '../ui.js';

const ms = (v: number | null) => (v === null ? '—' : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${v} ms`);

/** Many users at once: logins together, then the key pages and API reads in parallel bursts. */
export function LoadTab({ report }: { report: ConcurrencyReport | undefined }) {
  if (!report) {
    return (
      <div className="panel">
        <Empty icon={<Users size={18} />} title="Not run in this scan">
          Pick <b>Many users at once</b> in the scan box (verified sites). Several sessions per test account and as visitors log in together, then load the key pages and repeat the site’s own API reads at the
          same time — reads only, capped, and it stops as soon as the site starts failing or refusing.
        </Empty>
      </div>
    );
  }
  const failing = report.targets.filter((t) => Object.keys(t.load.errors).length);
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="panel">
        <div className="grid-cells cols-4">
          <Stat label="Users at once" value={report.sessions} hint={`${plural(report.rounds, 'round')} of bursts`} />
          <Stat label="Requests" value={report.requests} hint={`at most ${report.rps} per second`} />
          <Stat label="Failing together" value={failing.length} hint="worked alone, failed together" tone={failing.length ? 'bad' : undefined} />
          <Stat label="Took" value={ms(report.durationMs)} hint={`${report.targets.length} pages and endpoints`} />
        </div>
        {report.stopped ? (
          <div className="callout info" style={{ margin: 12 }}>
            Stopped early: {report.stopped}
          </div>
        ) : null}
      </div>

      {report.logins.length ? (
        <div className="panel">
          <div className="panel-head">
            <Lock size={14} /> <span className="title">Logging in at the same time</span>
          </div>
          <table className="table" style={{ fontSize: 13 }}>
            <thead>
              <tr>
                <th>Account</th>
                <th>Logins</th>
                <th>Worked</th>
                <th>Median</th>
                <th>Slowest</th>
                <th>Still logged in after all</th>
              </tr>
            </thead>
            <tbody>
              {report.logins.map((l) => (
                <tr key={l.role}>
                  <td style={{ fontWeight: 500 }}>{l.role}</td>
                  <td>{l.mode === 'parallel' ? `${l.attempted} at once` : `1 login, used in ${l.attempted} places`}</td>
                  <td style={l.ok < l.attempted ? { color: 'var(--verdict-not-ready)', fontWeight: 600 } : undefined}>
                    {l.ok} of {l.attempted}
                  </td>
                  <td>{ms(l.p50)}</td>
                  <td>{ms(l.p95)}</td>
                  <td style={l.stillLoggedIn < l.ok ? { color: 'var(--verdict-risks)', fontWeight: 600 } : undefined}>
                    {l.stillLoggedIn} of {l.ok}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {report.logins.some((l) => l.mode === 'shared') ? (
            <div className="faint" style={{ margin: '0 16px 12px', fontSize: 13 }}>
              Accounts with two-step login, email codes or a pasted session log in once and share it — a code cannot be used several times at once.
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="panel" style={{ overflowX: 'auto' }}>
        <table className="table" style={{ fontSize: 13 }}>
          <thead>
            <tr>
              <th>Page or endpoint</th>
              <th>Alone</th>
              <th>Together: median</th>
              <th>Together: slowest 5%</th>
              <th>Worked</th>
              <th>Errors</th>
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
                      <span className="badge">{t.kind === 'api' ? 'API' : 'page'}</span>
                      <span className="ellipsis" style={{ fontFamily: 'var(--font-mono)' }} title={t.url}>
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
                    {ms(t.base.ms)} <span className="faint">· {t.base.status || 'no answer'}</span>
                  </td>
                  <td className="nowrap">{t.load.requests ? ms(t.load.p50) : <span className="faint">not tested (failed alone)</span>}</td>
                  <td className="nowrap" style={slow ? { color: 'var(--verdict-risks)', fontWeight: 600 } : undefined}>
                    {t.load.requests ? ms(t.load.p95) : ''}
                  </td>
                  <td className="nowrap">{t.load.requests ? `${t.load.ok} of ${t.load.requests}` : ''}</td>
                  <td className="nowrap">
                    {errors.map(([k, c]) => (
                      <span key={k} className={`badge ${k === '429' || k === '503' ? 'v-ready-with-risks' : 'v-not-ready'}`} style={{ marginInlineEnd: 4 }}>
                        {k} ×{c}
                      </span>
                    ))}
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
