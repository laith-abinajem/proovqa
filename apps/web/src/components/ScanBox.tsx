import { ArrowRight, Eye, Loader2, Lock, Users } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, ENGINE_LABEL, PRESETS, type Engine, type PlanPreview, type PresetName, type Project } from '../api.js';
import { shortUrl, siteFor } from '../format.js';
import { LoginsDialog } from './Logins.js';
import { VerifyDialog } from './VerifyDialog.js';
import { navigate } from '../router.js';
import { Modal, useAsync, useToast } from '../ui.js';

/** The command box: paste a URL, pick a size, preview the plan or scan. */
export function ScanBox({ autoFocus = false, initial = '' }: { autoFocus?: boolean; initial?: string }) {
  const toast = useToast();
  const [target, setTarget] = useState(initial);
  const [preset, setPreset] = useState<PresetName>('standard');
  const [env, setEnv] = useState<'production' | 'test'>('production');
  const [busy, setBusy] = useState<'scan' | 'preview' | null>(null);
  const [plan, setPlan] = useState<PlanPreview | null>(null);
  const [loggedIn, setLoggedIn] = useState(true);
  const [submitForms, setSubmitForms] = useState(false);
  // Many users at once: 0 = off; a live site allows up to 10, staging up to 25.
  const [users, setUsers] = useState(0);
  const [engines, setEngines] = useState<Engine[]>([...PRESETS.standard.engines]);
  const pickPreset = (p: PresetName) => {
    setPreset(p);
    setEngines([...PRESETS[p].engines]);
  };
  const toggleEngine = (e: Engine) => setEngines((list) => (list.includes(e) ? list.filter((x) => x !== e) : [...list, e]));
  const sites = useAsync<Project[]>(() => api.projects(), []);
  const site = useMemo(() => siteFor(target, sites.data ?? []), [target, sites.data]);
  const roles = site?.logins.map((l) => l.role) ?? [];
  // A site that opens with a login page and has no test login yet: offer to add one first.
  const [wall, setWall] = useState<{ target: string; loginUrl: string } | null>(null);
  const [loginsFor, setLoginsFor] = useState<{ projectId: string; origin: string; loginUrl: string } | null>(null);
  const [verifyFor, setVerifyFor] = useState<{ projectId: string; origin: string } | null>(null);
  useEffect(() => {
    const t = target.trim();
    if (roles.length || !/^https?:\/\/[^\s/]+/i.test(t)) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      // A check that fails only means no hint here; the scan itself reports a login wall.
      api.loginCheck(t).then(
        (r) => !cancelled && setWall(r.loginWall && r.loginUrl ? { target: t, loginUrl: r.loginUrl } : null),
        () => !cancelled && setWall(null),
      );
    }, 800);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [target, roles.length]);
  const showWall = !!wall && wall.target === target.trim() && !roles.length;
  const addLogin = async () => {
    if (!wall) return;
    try {
      const s = await api.ensureSite(wall.target);
      setLoginsFor({ projectId: s.id, origin: s.origin, loginUrl: wall.loginUrl });
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  const body = () => {
    const { maxPages, maxFullPages, lightBrowser } = PRESETS[preset];
    return {
      target: target.trim(),
      maxPages,
      maxFullPages,
      lightBrowser,
      engines,
      envType: env,
      ...(submitForms ? { submitForms: true } : {}),
      ...(users ? { concurrency: { sessions: env === 'test' ? users : Math.min(users, 10) } } : {}),
      ...(roles.length && !loggedIn ? { logins: false } : {}),
    };
  };

  const start = async () => {
    if (!target.trim()) return;
    setBusy('scan');
    try {
      const { scanId } = await api.startScan(body());
      navigate({ name: 'scan', id: scanId, tab: 'overview' });
    } catch (e) {
      toast((e as Error).message, true);
      setBusy(null);
    }
  };
  const preview = async () => {
    if (!target.trim()) return;
    setBusy('preview');
    try {
      const { envType: _env, ...b } = body();
      setPlan(await api.preview(b));
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <form
        className="command"
        onSubmit={(e) => {
          e.preventDefault();
          void start();
        }}
      >
        <div className="cmd-row">
          <span className="faint mono" style={{ fontSize: 13 }}>
            URL
          </span>
          <input
            autoFocus={autoFocus}
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder="https://yourstore.com"
            aria-label="Website address"
            autoComplete="off"
            spellCheck={false}
          />
          <button type="button" className="btn" onClick={() => void preview()} disabled={!target.trim() || busy !== null}>
            {busy === 'preview' ? <Loader2 size={14} className="spin" /> : <Eye size={14} />}
            Preview plan
          </button>
          <button className="btn primary" disabled={!target.trim() || busy !== null}>
            {busy === 'scan' ? <Loader2 size={14} className="spin" /> : null}
            Scan
            <ArrowRight size={14} />
          </button>
        </div>
        <div className="opts">
          <span className="seg" role="radiogroup" aria-label="Scan size">
            {(Object.keys(PRESETS) as PresetName[]).map((p) => (
              <button key={p} type="button" className={preset === p ? 'on' : ''} onClick={() => pickPreset(p)} aria-pressed={preset === p}>
                {PRESETS[p].label}
              </button>
            ))}
          </span>
          <span className="faint">{PRESETS[preset].note}</span>
          <span className="row" style={{ gap: 4 }} title="Also check the key pages in Safari's engine (as an iPhone) and Firefox">
            <span className="faint">Also in</span>
            {(Object.keys(ENGINE_LABEL) as Engine[]).map((e) => (
              <button key={e} type="button" className={`chip${engines.includes(e) ? ' on' : ''}`} aria-pressed={engines.includes(e)} onClick={() => toggleEngine(e)}>
                {ENGINE_LABEL[e]}
              </button>
            ))}
          </span>
          {roles.length ? (
            <label className="row" style={{ gap: 6 }} title="Uses the test logins saved for this site (Sites → Logins)">
              <input type="checkbox" checked={loggedIn} onChange={(e) => setLoggedIn(e.target.checked)} />
              <Lock size={12} /> Also logged in as {roles.join(', ')}
            </label>
          ) : null}
          <label
            className="row"
            style={{ gap: 6 }}
            title="Off: forms are filled and checked in the page, and nothing they send reaches the site. On: correct entries (and up to two wrong ones the page lets out) are sent, creating test records marked “Proov test”. Login, payment and account forms are never sent."
          >
            <input type="checkbox" checked={submitForms} onChange={(e) => setSubmitForms(e.target.checked)} /> Submit forms with test data
          </label>
          <label
            className="row"
            style={{ gap: 6 }}
            title="Verified sites only. This many sessions per test account (and as visitors) log in at the same time, then load the key pages and repeat the site's own API reads together, in short capped bursts — reads only. Finds logins that fail together, sessions that end each other, and pages that fail or slow down only under parallel use."
          >
            <Users size={12} /> Many users at once
            <select className="select" style={{ padding: '3px 8px', fontSize: 12.5 }} value={users} onChange={(e) => setUsers(Number(e.target.value))}>
              <option value={0}>off</option>
              <option value={5}>5</option>
              <option value={10}>10</option>
              {env === 'test' ? <option value={25}>25</option> : null}
            </select>
          </label>
          <span className="sp" />
          <label className="row" style={{ gap: 6 }}>
            Environment
            <select className="select" style={{ padding: '3px 8px', fontSize: 12.5 }} value={env} onChange={(e) => setEnv(e.target.value as 'production' | 'test')}>
              <option value="production">Live site (read-only)</option>
              <option value="test">Staging / test</option>
            </select>
          </label>
        </div>
        {showWall ? (
          <div className="callout info row wrap" style={{ margin: '0 12px 12px', gap: 10 }}>
            <Lock size={15} style={{ flex: 'none' }} />
            <span style={{ flex: '1 1 320px' }}>
              This site opens with a login page (<span className="mono">{shortUrl(wall!.loginUrl)}</span>). Without a test login Proov can only test what a visitor sees — mostly that login page.
            </span>
            <button type="button" className="btn primary sm" onClick={() => void addLogin()}>
              <Lock size={13} /> Add a test login
            </button>
          </div>
        ) : null}
      </form>
      {plan ? <PlanModal plan={plan} onClose={() => setPlan(null)} onStart={() => void start()} /> : null}
      {loginsFor ? (
        <LoginsDialog
          projectId={loginsFor.projectId}
          origin={loginsFor.origin}
          loginUrl={loginsFor.loginUrl}
          onVerify={() => {
            setVerifyFor({ projectId: loginsFor.projectId, origin: loginsFor.origin });
            setLoginsFor(null);
          }}
          onClose={() => {
            setLoginsFor(null);
            sites.reload();
          }}
        />
      ) : null}
      {verifyFor ? <VerifyDialog projectId={verifyFor.projectId} host={verifyFor.origin} onClose={() => setVerifyFor(null)} /> : null}
    </>
  );
}

function PlanModal({ plan, onClose, onStart }: { plan: PlanPreview; onClose: () => void; onStart: () => void }) {
  if (!plan.ok) {
    return (
      <Modal title="This site can't be scanned" onClose={onClose}>
        <div className="callout">{plan.reason}</div>
      </Modal>
    );
  }
  const n = (k: string) => plan.pages.filter((p) => p.pass === k).length;
  const minutes = Math.max(1, Math.ceil(plan.estimateSeconds / 60));
  return (
    <Modal title={`Test plan · ${plan.startUrl ?? ''}`} onClose={onClose} wide>
      <div className="panel" style={{ marginBottom: 16 }}>
        <div className="grid-cells cols-4">
          <Cell label="Pages planned" value={plan.pages.length} hint={`${plan.discoveredTotal} discovered${plan.capped ? ' (capped)' : ''}`} />
          <Cell label="Full browser tests" value={n('full')} hint={`${n('light')} light checks`} />
          <Cell label="Page kinds" value={plan.templates} hint={plan.profile ? [plan.profile.platform, ...(plan.profile.profiles ?? [])].filter(Boolean).join(' · ') : ''} />
          <Cell label="Estimated time" value={`~${minutes}`} hint={plan.logins ? `minutes, incl. logged-in pages` : 'minutes'} />
        </div>
      </div>
      {plan.logins ? (
        <div className="callout info row" style={{ gap: 8, marginBottom: 16 }}>
          <Lock size={14} style={{ flex: 'none' }} />
          <span>
            Also logs in as <b>{plan.logins.roles.join(', ')}</b> and tests the pages only {plan.logins.roles.length > 1 ? 'those accounts' : 'that account'} can see (about{' '}
            {Math.max(1, Math.round(plan.logins.extraSeconds / 60))} min more). They are not listed here: they are found after logging in.
          </span>
        </div>
      ) : null}
      <div className="panel" style={{ maxHeight: '46vh', overflow: 'auto' }}>
        <table className="table">
          <thead>
            <tr>
              <th>Page</th>
              <th>Kind</th>
              <th>Test</th>
            </tr>
          </thead>
          <tbody>
            {plan.pages.map((p) => (
              <tr key={p.url}>
                <td style={{ maxWidth: 420 }}>
                  <div className="ellipsis">{p.title || p.url}</div>
                  <div className="faint ellipsis" style={{ fontSize: 12 }}>
                    {p.url}
                  </div>
                </td>
                <td className="mono faint" style={{ fontSize: 12 }}>
                  {p.pattern}
                </td>
                <td className="nowrap">
                  {p.pass === 'full' ? (
                    <span className="badge" style={{ color: 'var(--highlight)' }}>
                      Full browser{p.critical ? ' · key page' : ''}
                    </span>
                  ) : p.pass === 'light' ? (
                    <span className="badge">Light</span>
                  ) : (
                    <span className="badge v-not-ready">HTTP {p.status}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row" style={{ marginTop: 16 }}>
        {plan.skippedByRobots ? <span className="faint">{plan.skippedByRobots} page(s) skipped by robots.txt</span> : null}
        <span className="sp" />
        <button className="btn" onClick={onClose}>
          Close
        </button>
        <button className="btn primary" onClick={onStart}>
          Start this scan <ArrowRight size={14} />
        </button>
      </div>
    </Modal>
  );
}

function Cell({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="stat">
      <div className="eyebrow">{label}</div>
      <div className="v">{value}</div>
      {hint ? <div className="hint ellipsis">{hint}</div> : null}
    </div>
  );
}
