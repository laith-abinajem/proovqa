import { Bug, CheckCircle2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { TopBar } from '../App.js';
import { api, type Finding, type Severity, type SiteFinding } from '../api.js';
import { IssueDrawer } from '../components/IssueDrawer.js';
import { ago, CATEGORY_LABEL, hostOf, SEVERITY_LABEL, shortUrl } from '../format.js';
import { Empty, SeverityTag, Skeleton, Stat, useAsync } from '../ui.js';

export function Issues() {
  const res = useAsync<SiteFinding[]>(() => api.issues(), []);
  const [site, setSite] = useState('');
  const [sev, setSev] = useState<Severity | ''>('');
  const [cat, setCat] = useState('');
  const [open, setOpen] = useState<SiteFinding | null>(null);
  const [overrides, setOverrides] = useState<Record<string, Finding>>({});

  const all = (res.data ?? []).map((f) => ({ ...f, ...(overrides[f.id] ?? {}) }) as SiteFinding);
  const openBugs = all.filter((f) => (f.type ?? 'bug') === 'bug' && (f.customerStatus ?? 'open') === 'open');
  const sites = useMemo(() => [...new Set(openBugs.map((f) => hostOf(f.site)))].sort(), [openBugs]);
  const cats = useMemo(() => [...new Set(openBugs.map((f) => f.category))].sort(), [openBugs]);
  const shown = openBugs.filter((f) => (!site || hostOf(f.site) === site) && (!sev || f.severity === sev) && (!cat || f.category === cat));
  const count = (s: Severity) => openBugs.filter((f) => f.severity === s).length;

  return (
    <>
      <TopBar crumbs={[{ label: 'Issues' }]} />
      <div className="content">
        <div className="page-head">
          <div>
            <h1>Issues</h1>
            <div className="sub">Every open, verified bug across your sites — from each site's latest scan. Fix the blockers first.</div>
          </div>
        </div>
        <div className="panel" style={{ marginBottom: 16 }}>
          <div className="grid-cells cols-4">
            {(['S1', 'S2', 'S3', 'S4'] as Severity[]).map((s) => (
              <button key={s} className="stat" style={{ textAlign: 'start', border: 0, cursor: 'pointer', outline: sev === s ? '1px solid var(--text-faint)' : undefined }} onClick={() => setSev(sev === s ? '' : s)}>
                <div className="row">
                  <SeverityTag value={s} />
                  <span className="eyebrow">{SEVERITY_LABEL[s]}</span>
                </div>
                <div className="v">{count(s)}</div>
              </button>
            ))}
          </div>
        </div>
        <div className="row wrap" style={{ marginBottom: 14 }}>
          <select className="select" value={site} onChange={(e) => setSite(e.target.value)}>
            <option value="">All sites</option>
            {sites.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <select className="select" value={cat} onChange={(e) => setCat(e.target.value)}>
            <option value="">All areas</option>
            {cats.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABEL[c] ?? c}
              </option>
            ))}
          </select>
          {sev ? (
            <button className="chip on" onClick={() => setSev('')}>
              {sev} ✕
            </button>
          ) : null}
        </div>
        <div className="panel list">
          {res.loading ? (
            <div className="panel-pad">
              <Skeleton h={100} />
            </div>
          ) : shown.length ? (
            shown.map((f) => (
              <button key={`${f.scanId}-${f.id}`} className="item click" style={{ width: '100%', border: 0, background: 'transparent', textAlign: 'start' }} onClick={() => setOpen(f)}>
                <SeverityTag value={f.severity} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="ellipsis" style={{ fontWeight: 500 }}>
                    {f.title}
                  </div>
                  <div className="faint ellipsis" style={{ fontSize: 12, marginTop: 2 }}>
                    {hostOf(f.site)} · {CATEGORY_LABEL[f.category] ?? f.category} · {shortUrl(f.url)}
                  </div>
                </div>
                <span className="faint nowrap" style={{ fontSize: 12 }}>
                  {ago(f.scannedAt)}
                </span>
                {f.shotSrc ? <img className="thumb" src={f.shotSrc} alt="" loading="lazy" /> : null}
              </button>
            ))
          ) : (
            <Empty icon={openBugs.length ? <Bug size={18} /> : <CheckCircle2 size={18} />} title={openBugs.length ? 'Nothing matches these filters' : 'No open bugs'}>
              {openBugs.length ? null : 'Scan a site to see its issues here.'}
            </Empty>
          )}
        </div>
        {all.length ? (
          <div className="panel" style={{ marginTop: 16 }}>
            <div className="grid-cells cols-3">
              <Stat label="Needs review" value={all.filter((f) => f.type === 'needs-review').length} hint="doubtful results for a person to check" />
              <Stat label="Accepted or won't fix" value={all.filter((f) => f.customerStatus === 'accepted-risk' || f.customerStatus === 'wont-fix').length} hint="no longer affect the verdict" />
              <Stat label="Marked not a bug" value={all.filter((f) => f.customerStatus === 'disputed').length} hint="Proov learns from these" />
            </div>
          </div>
        ) : null}
      </div>
      {open ? (
        <IssueDrawer
          finding={open}
          onClose={() => setOpen(null)}
          onChanged={(f) => {
            setOverrides((o) => ({ ...o, [f.id]: f }));
            setOpen({ ...open, ...f });
          }}
        />
      ) : null}
    </>
  );
}
