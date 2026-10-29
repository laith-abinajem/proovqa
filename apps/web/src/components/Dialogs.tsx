import { Copy, ExternalLink, Link2 } from 'lucide-react';
import { useState } from 'react';
import { api, PRESETS, type PresetName, type ShareLink } from '../api.js';
import { navigate } from '../router.js';
import { Modal, useAsync, useCopy, useToast } from '../ui.js';

export function ShareDialog({ scanId, onClose }: { scanId: string; onClose: () => void }) {
  const toast = useToast();
  const { copy, view } = useCopy();
  const links = useAsync<ShareLink[]>(() => api.shares(scanId), [scanId]);
  const [mode, setMode] = useState('owner');
  const [lang, setLang] = useState('en');
  const [days, setDays] = useState(14);
  const [created, setCreated] = useState<string | null>(null);

  const create = async () => {
    try {
      const r = await api.createShare(scanId, { mode, lang, days });
      setCreated(r.url);
      links.reload();
      void copy('Link', r.url);
    } catch (e) {
      toast((e as Error).message, true);
    }
  };
  const revoke = async (id: string) => {
    await api.revokeShare(id);
    links.reload();
    toast('Link revoked');
  };

  return (
    <Modal title="Share this report" onClose={onClose}>
      <p className="muted" style={{ marginTop: 0 }}>
        Anyone with the link can read the report without an account. Links expire, can be revoked at any time, and never include security details.
      </p>
      <div className="row wrap" style={{ gap: 12, alignItems: 'flex-end' }}>
        <label className="field">
          Report
          <select className="select" value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="owner">Owner summary</option>
            <option value="developer">Developer report</option>
          </select>
        </label>
        <label className="field">
          Language
          <select className="select" value={lang} onChange={(e) => setLang(e.target.value)}>
            <option value="en">English</option>
            <option value="ar">العربية</option>
          </select>
        </label>
        <label className="field">
          Expires after
          <select className="select" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {[1, 7, 14, 30, 90].map((d) => (
              <option key={d} value={d}>
                {d} day{d > 1 ? 's' : ''}
              </option>
            ))}
          </select>
        </label>
        <button className="btn primary" onClick={() => void create()}>
          <Link2 size={14} /> Create link
        </button>
      </div>
      {created ? (
        <div className="row" style={{ marginTop: 14 }}>
          <div className="code ellipsis" style={{ flex: 1 }}>
            {created}
          </div>
          <button className="btn sm" onClick={() => void copy('Link', created)}>
            <Copy size={13} />
          </button>
          <a className="btn sm" href={created} target="_blank" rel="noreferrer">
            <ExternalLink size={13} />
          </a>
        </div>
      ) : null}
      {links.data?.length ? (
        <>
          <h2 className="sec">Links</h2>
          <div className="panel">
            <table className="table">
              <thead>
                <tr>
                  <th>Report</th>
                  <th>Expires</th>
                  <th>Views</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {links.data.map((l) => {
                  const dead = l.revokedAt || new Date(l.expiresAt) < new Date();
                  return (
                    <tr key={l.id}>
                      <td>
                        {l.mode === 'owner' ? 'Owner summary' : 'Developer report'} · {l.lang === 'ar' ? 'العربية' : 'English'}
                      </td>
                      <td className="muted">{l.revokedAt ? 'revoked' : new Date(l.expiresAt) < new Date() ? 'expired' : new Date(l.expiresAt).toLocaleDateString()}</td>
                      <td className="num">{l.views}</td>
                      <td style={{ textAlign: 'end' }}>
                        {dead ? null : (
                          <button className="btn sm danger" onClick={() => void revoke(l.id)}>
                            Revoke
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
      {view}
    </Modal>
  );
}

export function MonitorDialog({ target, onClose }: { target: string; onClose: () => void }) {
  const toast = useToast();
  const [site, setSite] = useState(target);
  const [interval, setIntervalHours] = useState(24);
  const [preset, setPreset] = useState<PresetName>('standard');
  const [email, setEmail] = useState('');
  const [slack, setSlack] = useState('');
  const [onlyChanges, setOnlyChanges] = useState(true);
  const [busy, setBusy] = useState(false);

  const create = async () => {
    setBusy(true);
    try {
      const p = PRESETS[preset];
      await api.createMonitor({ target: site.trim(), intervalHours: interval, maxPages: p.maxPages, maxFullPages: p.maxFullPages, notifyEmail: email.trim() || null, slackWebhook: slack.trim() || null, onlyChanges });
      toast('Monitor created');
      onClose();
      navigate({ name: 'monitors' });
    } catch (e) {
      toast((e as Error).message, true);
      setBusy(false);
    }
  };

  return (
    <Modal title="Monitor this site" onClose={onClose}>
      <p className="muted" style={{ marginTop: 0 }}>
        Proov re-scans on a schedule and alerts you only when something changes: new bugs, bugs that came back, or a different verdict.
      </p>
      <div className="stack" style={{ gap: 12 }}>
        <label className="field">
          Website
          <input className="input" value={site} onChange={(e) => setSite(e.target.value)} placeholder="https://yourstore.com" />
        </label>
        <div className="row wrap" style={{ gap: 12 }}>
          <label className="field" style={{ flex: 1 }}>
            Every
            <select className="select" value={interval} onChange={(e) => setIntervalHours(Number(e.target.value))}>
              <option value={6}>6 hours</option>
              <option value={24}>day</option>
              <option value={168}>week</option>
            </select>
          </label>
          <label className="field" style={{ flex: 1 }}>
            Scan size
            <select className="select" value={preset} onChange={(e) => setPreset(e.target.value as PresetName)}>
              {(Object.keys(PRESETS) as PresetName[]).map((p) => (
                <option key={p} value={p}>
                  {PRESETS[p].label} · {PRESETS[p].note}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="field">
          Email alerts to
          <input className="input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" type="email" />
        </label>
        <label className="field">
          Slack webhook (optional)
          <input className="input" value={slack} onChange={(e) => setSlack(e.target.value)} placeholder="https://hooks.slack.com/services/…" />
        </label>
        <label className="row" style={{ gap: 8 }}>
          <input type="checkbox" checked={onlyChanges} onChange={(e) => setOnlyChanges(e.target.checked)} />
          <span>Only alert when something changed</span>
        </label>
        <div className="row">
          <span className="sp" />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || !site.trim()} onClick={() => void create()}>
            Create monitor
          </button>
        </div>
      </div>
    </Modal>
  );
}
