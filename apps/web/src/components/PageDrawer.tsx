import { ExternalLink } from 'lucide-react';
import { useState } from 'react';
import type { Finding, PageResult } from '../api.js';
import { Drawer, SeverityTag } from '../ui.js';
import { EvidenceDock } from './Evidence.js';

/** Exact pages a finding was seen on (its own URL plus the "All affected pages" list). */
export function pagesOf(f: Finding): string[] {
  const all = (f.steps ?? []).find((s) => s.startsWith('All affected pages: '));
  const list = all ? all.slice('All affected pages: '.length).split(' , ').map((u) => u.trim()) : [];
  return [f.url, ...list];
}

const VIEW_LABEL: Record<string, string> = {
  mobile: 'Phone',
  tablet: 'Tablet',
  desktop: 'Desktop',
  'desktop-full': 'Full page',
  'webkit-mobile': 'Safari · iPhone',
  'firefox-desktop': 'Firefox',
};

export function PageDrawer({ page, findings, onClose, onOpenFinding }: { page: PageResult; findings: Finding[]; onClose: () => void; onOpenFinding: (f: Finding) => void }) {
  const [view, setView] = useState(page.shots.find((s) => s.viewport === 'desktop')?.viewport ?? page.shots[0]?.viewport ?? '');
  const shot = page.shots.find((s) => s.viewport === view);
  const m = page.metrics ?? null;
  const screens = page.screens ?? [];
  const here = findings.filter((f) => pagesOf(f).includes(page.url));

  return (
    <Drawer
      title={
        <span className="row" style={{ gap: 10 }}>
          <span className={`dot ${page.status}`} />
          <span className="ellipsis">{page.title || page.url}</span>
        </span>
      }
      onClose={onClose}
      actions={
        <a className="btn sm" href={page.url} target="_blank" rel="noreferrer">
          Open <ExternalLink size={13} />
        </a>
      }
    >
      <div className="faint" style={{ fontSize: 12.5, wordBreak: 'break-all', marginBottom: 12 }}>
        {page.url} · {page.depth === 'full' ? 'full browser test' : 'light check'} · HTTP {page.httpStatus ?? '—'}
        {page.role ? ` · logged in as "${page.role}"` : ''}
        {page.notTestedReason ? ` · ${page.notTestedReason}` : ''}
      </div>

      {page.shots.length ? (
        <>
          <div className="seg" style={{ marginBottom: 10 }}>
            {page.shots.map((s) => (
              <button key={s.viewport} className={view === s.viewport ? 'on' : ''} onClick={() => setView(s.viewport)}>
                {VIEW_LABEL[s.viewport] ?? s.viewport}
              </button>
            ))}
          </div>
          {shot ? (
            <div className="shot-frame" style={{ maxWidth: view === 'mobile' ? 320 : view === 'tablet' ? 480 : '100%', maxHeight: 560, overflow: 'auto' }}>
              <img src={shot.src} alt={`${VIEW_LABEL[shot.viewport] ?? shot.viewport} screenshot`} />
            </div>
          ) : null}
        </>
      ) : (
        <div className="callout">No screenshots for this page.</div>
      )}

      {screens.length ? (
        <>
          <h2 className="sec">Screen sizes · {screens.filter((x) => x.ok).length} of {screens.length} fit</h2>
          <div className="panel">
            <table className="table">
              <tbody>
                {screens.map((x) => (
                  <tr key={x.name}>
                    <td style={{ width: 28 }}>
                      <span className={`dot ${x.ok ? 'pass' : 'issues'}`} />
                    </td>
                    <td>{x.label}</td>
                    <td className="mono faint" style={{ fontSize: 12 }}>
                      {x.width}×{x.height}
                    </td>
                    <td style={{ textAlign: 'end' }} className={x.ok ? 'faint' : ''}>
                      {x.ok ? 'fits' : `scrolls sideways (${x.contentWidth}px wide)`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      {m && m['lcp'] ? (
        <>
          <h2 className="sec">Speed (lab)</h2>
          <div className="panel">
            <div className="grid-cells cols-4">
              <Metric label="LCP" value={`${((m['lcp'] ?? 0) / 1000).toFixed(1)}s`} good={(m['lcp'] ?? 0) <= 2500} />
              <Metric label="CLS" value={String(m['cls'] ?? 0)} good={(m['cls'] ?? 0) <= 0.1} />
              <Metric label="TTFB" value={`${m['ttfb'] ?? 0}ms`} good={(m['ttfb'] ?? 0) <= 800} />
              <Metric label="Weight" value={`${((m['bytes'] ?? 0) / 1e6).toFixed(1)} MB`} good={(m['bytes'] ?? 0) <= 3e6} />
            </div>
          </div>
        </>
      ) : null}

      {page.id && page.hasEvidence ? (
        <>
          <h2 className="sec">Console &amp; network</h2>
          <EvidenceDock pageResultId={page.id} />
        </>
      ) : null}

      {page.checkErrors?.length ? (
        <div className="callout" style={{ marginTop: 16 }}>
          Checks that could not run here: {page.checkErrors.join(' · ')}
        </div>
      ) : null}

      <h2 className="sec">Issues on this page · {here.length}</h2>
      <div className="panel list">
        {here.length ? (
          here.map((f) => (
            <button key={f.id} className="item click" style={{ width: '100%', border: 0, background: 'transparent', textAlign: 'start' }} onClick={() => onOpenFinding(f)}>
              <SeverityTag value={f.severity} />
              <span className="ellipsis" style={{ flex: 1 }}>
                {f.title}
              </span>
            </button>
          ))
        ) : (
          <div className="empty" style={{ padding: 24 }}>
            Nothing found on this page.
          </div>
        )}
      </div>
    </Drawer>
  );
}

function Metric({ label, value, good }: { label: string; value: string; good: boolean }) {
  return (
    <div className="stat">
      <div className="eyebrow">{label}</div>
      <div className="v" style={{ fontSize: 20, color: good ? 'var(--verdict-ready)' : 'var(--verdict-risks)' }}>
        {value}
      </div>
    </div>
  );
}
