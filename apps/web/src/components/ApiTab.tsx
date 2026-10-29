import { Braces, Lock } from 'lucide-react';
import { useState } from 'react';
import type { ApiCoverage, ApiEndpoint } from '../api.js';
import { plural, shortUrl } from '../format.js';
import { Empty } from '../ui.js';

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

/** Every API endpoint the site's pages called while Proov tested them. */
export function ApiTab({ api }: { api: ApiCoverage | undefined }) {
  const [open, setOpen] = useState<string | null>(null);
  const endpoints = api?.endpoints ?? [];
  if (!endpoints.length) {
    return (
      <div className="panel">
        <Empty icon={<Braces size={18} />} title="No API calls seen">
          The tested pages did not call the site’s own API (fetch or XHR) while they loaded. Server-rendered sites often have none.
        </Empty>
      </div>
    );
  }
  const n = apiCounts(api);
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="panel">
        <div className="grid-cells cols-4">
          <Cell label="Endpoints" value={n.endpoints} hint={`${plural(api!.calls, 'call')} seen`} />
          <Cell label="Slow" value={n.slow} hint="over 1 s (reads) or 2 s (writes)" tone={n.slow ? 'warn' : undefined} />
          <Cell label="With errors" value={n.failing} hint="answered 4xx or 5xx" tone={n.failing ? 'bad' : undefined} />
          <Cell label="Logged in" value={endpoints.filter((e) => e.roles.length).length} hint="seen with a test account" />
        </div>
        <div className="faint" style={{ margin: '0 16px 14px', fontSize: 13 }}>
          Read from what the pages did — Proov sends no extra request. Problems (slow, failing, leaking, changed since the last scan) are in Findings.
        </div>
      </div>
      <div className="panel" style={{ overflowX: 'auto' }}>
        <table className="table" style={{ fontSize: 13 }}>
          <thead>
            <tr>
              <th>Endpoint</th>
              <th>Calls</th>
              <th>Answers</th>
              <th>Median</th>
              <th>p95</th>
              <th>Fields</th>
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
                      <span className="ellipsis" style={{ fontFamily: 'var(--font-mono)' }} title={e.path}>
                        {e.path}
                        {e.query.length ? <span className="faint">?{e.query.join('&')}</span> : null}
                      </span>
                      {e.roles.length ? (
                        <span className="badge" title="Seen with a test account">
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
                          <span className="eyebrow">Example</span> <code style={{ wordBreak: 'break-all' }}>{e.sample}</code>
                        </div>
                        <div>
                          <span className="eyebrow">Called from</span> {e.pages.map((p) => shortUrl(p)).join(' · ')}
                        </div>
                        {fields.length ? (
                          <div className="row wrap" style={{ gap: 4 }}>
                            {fields.map((f) => (
                              <span key={f} className="badge" style={{ fontFamily: 'var(--font-mono)' }}>
                                {f} <span className="faint">{e.shape[f]}</span>
                              </span>
                            ))}
                          </div>
                        ) : (
                          <div className="faint">No JSON structure recorded ({e.contentType || 'no content type'}).</div>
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
    </div>
  );
}

function Cell({ label, value, hint, tone }: { label: string; value: number | string; hint?: string; tone?: 'bad' | 'warn' | undefined }) {
  const color = tone === 'bad' ? 'var(--verdict-not-ready)' : tone === 'warn' ? 'var(--verdict-risks)' : undefined;
  return (
    <div className="stat">
      <div className="eyebrow">{label}</div>
      <div className="v" style={color ? { color } : undefined}>
        {value}
      </div>
      {hint ? <div className="hint ellipsis">{hint}</div> : null}
    </div>
  );
}
