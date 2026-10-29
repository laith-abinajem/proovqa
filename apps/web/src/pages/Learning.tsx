import { Sparkles } from 'lucide-react';
import { TopBar } from '../App.js';
import { api, type Pattern } from '../api.js';
import { CATEGORY_LABEL } from '../format.js';
import { Empty, SeverityTag, Skeleton, Stat, useAsync } from '../ui.js';

export function Learning() {
  const res = useAsync<Pattern[]>(() => api.patterns(), []);
  const rows = res.data ?? [];
  const confirmed = rows.reduce((n, r) => n + r.approved, 0);
  const rejected = rows.reduce((n, r) => n + r.rejected, 0);
  return (
    <>
      <TopBar crumbs={[{ label: 'Learning' }]} />
      <div className="content">
        <div className="page-head">
          <div>
            <h1>What Proov has learned</h1>
            <div className="sub">The issues Proov keeps finding across every site it tests. Each “Not a bug” you mark makes the rule more careful; each accepted finding confirms it.</div>
          </div>
        </div>
        <div className="panel" style={{ marginBottom: 16 }}>
          <div className="grid-cells cols-3">
            <Stat label="Issue types seen" value={rows.length} />
            <Stat label="Confirmed by people" value={confirmed} hint="accepted risk or won't fix" />
            <Stat label="Rejected by people" value={rejected} hint="marked not a bug" />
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
                  <th>Issue</th>
                  <th>Area</th>
                  <th>Severity</th>
                  <th>Sites</th>
                  <th>Times found</th>
                  <th>Confirmed / rejected</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.ruleId}>
                    <td>
                      {r.title}
                      <div className="mono faint" style={{ fontSize: 11.5 }}>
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
            <Empty icon={<Sparkles size={18} />} title="Nothing learned yet">
              Run a few scans — patterns appear here as Proov sees them on more sites.
            </Empty>
          )}
        </div>
      </div>
    </>
  );
}
