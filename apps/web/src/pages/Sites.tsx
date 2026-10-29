import { BadgeCheck, Globe, Lock, RefreshCcw, Send, ShieldCheck, ShieldQuestion } from 'lucide-react';
import { useState } from 'react';
import { TopBar } from '../App.js';
import { api, PRESETS, type Project, type ScanListItem } from '../api.js';
import { ago, hostOf } from '../format.js';
import { navigate } from '../router.js';
import { AccessDialog } from '../components/Access.js';
import { LoginsDialog } from '../components/Logins.js';
import { TrackerDialog } from '../components/Tracker.js';
import { VerifyDialog } from '../components/VerifyDialog.js';
import { Empty, Grade, Skeleton, useAsync, useToast, VerdictBadge } from '../ui.js';

export function Sites() {
  const projects = useAsync<Project[]>(() => api.projects(), []);
  const scans = useAsync<ScanListItem[]>(() => api.scans(), []);
  const [verifying, setVerifying] = useState<Project | null>(null);
  const [loginsOf, setLoginsOf] = useState<Project | null>(null);
  const [accessOf, setAccessOf] = useState<Project | null>(null);
  const [trackerOf, setTrackerOf] = useState<Project | null>(null);
  const toast = useToast();
  const latest = (p: Project) => (scans.data ?? []).find((s) => s.projectId === p.id && s.status === 'done');

  const rescan = async (p: Project) => {
    if (!p.origin) return;
    try {
      const { scanId } = await api.startScan({ target: p.origin + '/', ...PRESETS.standard, envType: 'production' });
      navigate({ name: 'scan', id: scanId, tab: 'overview' });
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  const list = (projects.data ?? []).filter((p) => /^https?:/.test(p.origin ?? ''));
  return (
    <>
      <TopBar crumbs={[{ label: 'Sites' }]} />
      <div className="content">
        <div className="page-head">
          <div>
            <h1>Sites</h1>
            <div className="sub">Every website you have scanned. Verify you own a site to unlock click-through checks, full security details and testing behind a login.</div>
          </div>
        </div>
        {projects.loading ? (
          <Skeleton h={180} />
        ) : list.length ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 12 }}>
            {list.map((p) => {
              const s = latest(p);
              return (
                <div key={p.id} className="panel">
                  <div className="panel-pad stack" style={{ gap: 12 }}>
                    <div className="row">
                      <div className="icon-tile">
                        <Globe size={16} />
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="ellipsis" style={{ fontWeight: 600 }}>
                          {hostOf(p.origin ?? p.name)}
                        </div>
                        <div className="faint" style={{ fontSize: 12 }}>
                          {s ? `scanned ${ago(s.finishedAt)}` : 'not scanned yet'}
                        </div>
                      </div>
                      <Grade score={s?.score ?? null} large />
                    </div>
                    <div className="row wrap" style={{ gap: 6 }}>
                      {s?.verdict ? <VerdictBadge value={s.verdict} /> : null}
                      {p.verified ? (
                        <span className="badge v-ready">
                          <BadgeCheck size={12} /> verified owner
                        </span>
                      ) : (
                        <span className="badge">
                          <ShieldQuestion size={12} /> not verified
                        </span>
                      )}
                      {s ? <span className="badge">{s.bugs} open bugs</span> : null}
                      {p.access.bypassHeader || p.access.stagingPassword ? (
                        <span className="badge" title="Proov sends this site's access settings with every request to it">
                          <ShieldCheck size={11} /> {[p.access.bypassHeader ? 'bypass header' : '', p.access.stagingPassword ? 'staging password' : ''].filter(Boolean).join(' + ')}
                        </span>
                      ) : null}
                      {p.tracker ? (
                        <span className="badge" title="Findings can be sent to this issue tracker">
                          <Send size={11} /> {p.tracker}
                        </span>
                      ) : null}
                      {p.logins.length ? (
                        <span className={`badge${p.logins.some((l) => l.lastOk === false) ? ' v-not-ready' : ''}`}>
                          <Lock size={11} /> {p.logins.map((l) => l.role).join(', ')}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="row wrap" style={{ borderTop: '1px solid var(--border)', padding: '10px 14px', gap: 6 }}>
                    {s ? (
                      <a className="btn sm" href={`#/scan/${s.id}`}>
                        Latest results
                      </a>
                    ) : null}
                    <button className="btn sm" onClick={() => void rescan(p)}>
                      <RefreshCcw size={13} /> Scan again
                    </button>
                    <span className="sp" />
                    <button className="btn ghost sm" onClick={() => setAccessOf(p)} title="Firewall bypass header, staging password">
                      <ShieldCheck size={13} /> Access
                    </button>
                    <button className="btn ghost sm" onClick={() => setLoginsOf(p)}>
                      <Lock size={13} /> Logins
                    </button>
                    <button className="btn ghost sm" onClick={() => setTrackerOf(p)} title="GitHub Issues, Jira or Linear">
                      <Send size={13} /> Issues
                    </button>
                    {p.verified ? null : (
                      <button className="btn ghost sm" onClick={() => setVerifying(p)}>
                        Verify
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="panel">
            <Empty icon={<Globe size={18} />} title="No sites yet">
              <a href="#/new">Scan your first site →</a>
            </Empty>
          </div>
        )}
      </div>
      {trackerOf ? (
        <TrackerDialog
          projectId={trackerOf.id}
          onClose={() => {
            setTrackerOf(null);
            projects.reload();
          }}
        />
      ) : null}
      {accessOf ? (
        <AccessDialog
          projectId={accessOf.id}
          origin={accessOf.origin ?? ''}
          onClose={() => {
            setAccessOf(null);
            projects.reload();
          }}
        />
      ) : null}
      {loginsOf ? (
        <LoginsDialog
          projectId={loginsOf.id}
          origin={loginsOf.origin ?? ''}
          onVerify={() => {
            setVerifying(loginsOf);
            setLoginsOf(null);
          }}
          onClose={() => {
            setLoginsOf(null);
            projects.reload();
          }}
        />
      ) : null}
      {verifying ? (
        <VerifyDialog
          projectId={verifying.id}
          host={verifying.origin ?? verifying.name}
          onClose={() => {
            setVerifying(null);
            projects.reload();
          }}
        />
      ) : null}
    </>
  );
}
