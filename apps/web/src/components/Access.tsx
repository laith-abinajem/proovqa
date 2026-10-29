import { Copy, KeyRound, Loader2, RefreshCcw, ShieldCheck, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api, type SiteAccess } from '../api.js';
import { hostOf } from '../format.js';
import { Modal, Skeleton, useAsync, useCopy, useToast } from '../ui.js';

/** The Cloudflare WAF custom-rule expression that lets requests with Proov's bypass header in. */
export const cloudflareRule = (header: string, value: string) => `(http.request.headers["${header}"][0] eq "${value}")`;

/** How Proov reaches a protected site: a firewall bypass header and a staging password. */
export function AccessDialog({ projectId, origin, onClose }: { projectId: string; origin: string; onClose: () => void }) {
  const toast = useToast();
  const { copy, view } = useCopy();
  const res = useAsync<SiteAccess>(() => api.access(projectId), [projectId]);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [staging, setStaging] = useState({ username: '', password: '' });
  const host = hostOf(origin);
  const a = res.data;

  const act = async (key: string, run: () => Promise<unknown>, done: string): Promise<boolean> => {
    setBusy(key);
    try {
      await run();
      res.reload();
      toast(done);
      return true;
    } catch (e) {
      toast((e as Error).message, true);
      return false;
    } finally {
      setBusy(null);
      setConfirm(null);
    }
  };
  const twice = (key: string, run: () => void) => (confirm === key ? run() : setConfirm(key));

  return (
    <Modal title={`Site access · ${host}`} onClose={onClose} wide>
      <p className="muted" style={{ marginTop: 0 }}>
        For sites behind a firewall, bot protection or a staging password. Proov sends these only to <b>{host}</b> and its subdomains — never to the other services its pages load
        (analytics, CDNs, payments).
      </p>
      {!a ? (
        <Skeleton h={160} />
      ) : (
        <div className="stack" style={{ gap: 16 }}>
          {!a.readable ? <div className="callout">These settings were saved under an older vault key. Make a new bypass header and enter the staging password again.</div> : null}

          <div className="panel panel-pad stack" style={{ gap: 10 }}>
            <div className="row">
              <ShieldCheck size={16} />
              <b>Firewall bypass header</b>
              <span className="sp" />
              {a.bypass ? <span className="badge v-ready">on</span> : <span className="badge">off</span>}
            </div>
            <div className="faint" style={{ fontSize: 13 }}>
              Bot protection (Cloudflare, Sucuri, Imperva…) may block ProovBot. Instead of allowing our IP addresses — which would let every Proov user past your firewall — add a skip
              rule for this secret header. Only requests that carry it get through.
            </div>
            {a.bypass ? (
              <>
                <CopyLine label="Header" value={a.bypass.header} onCopy={copy} />
                <CopyLine label="Value" value={a.bypass.value} onCopy={copy} />
                <div className="eyebrow" style={{ marginTop: 6 }}>
                  Cloudflare: Security → WAF → Custom rules → Create rule → Edit expression
                </div>
                <CopyLine label="Expression" value={cloudflareRule(a.bypass.header, a.bypass.value)} onCopy={copy} />
                <div className="faint" style={{ fontSize: 12.5 }}>
                  Action: <b>Skip</b> — all remaining custom rules, rate limiting rules, managed rules and Super Bot Fight Mode; also tick Browser Integrity Check. Other firewalls: allow
                  requests whose <span className="mono">{a.bypass.header}</span> header equals the value.
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <button className="btn sm" disabled={busy !== null} onClick={() => twice('rotate', () => void act('rotate', () => api.rotateBypass(projectId), 'New secret made — update your firewall rule'))}>
                    {busy === 'rotate' ? <Loader2 size={13} className="spin" /> : <RefreshCcw size={13} />} {confirm === 'rotate' ? 'The old one stops working — sure?' : 'Make a new secret'}
                  </button>
                  <button className="btn ghost sm danger" disabled={busy !== null} onClick={() => twice('bypass-off', () => void act('bypass-off', () => api.removeBypass(projectId), 'Bypass header removed'))}>
                    <Trash2 size={13} /> {confirm === 'bypass-off' ? 'Remove?' : 'Remove'}
                  </button>
                </div>
              </>
            ) : (
              <div>
                <button className="btn primary sm" disabled={busy !== null} onClick={() => void act('create', () => api.rotateBypass(projectId), 'Bypass header created')}>
                  {busy === 'create' ? <Loader2 size={13} className="spin" /> : <ShieldCheck size={13} />} Create a bypass header
                </button>
              </div>
            )}
          </div>

          <div className="panel panel-pad stack" style={{ gap: 10 }}>
            <div className="row">
              <KeyRound size={16} />
              <b>Staging password</b>
              <span className="sp" />
              {a.basicAuth ? <span className="badge v-ready">saved for {a.basicAuth.username}</span> : <span className="badge">off</span>}
            </div>
            <div className="faint" style={{ fontSize: 13 }}>
              For staging or preview sites where the browser asks for a username and password before showing anything (HTTP basic auth). This is not a test account — add those in
              Logins.
            </div>
            <form
              className="row wrap"
              style={{ gap: 8, alignItems: 'flex-end' }}
              autoComplete="off"
              onSubmit={(e) => {
                e.preventDefault();
                if (staging.username.trim() && staging.password)
                  void act('staging', () => api.setStagingPassword(projectId, { username: staging.username.trim(), password: staging.password }), 'Staging password saved').then((ok) => {
                    if (ok) setStaging({ username: '', password: '' });
                  });
              }}
            >
              <label className="field" style={{ flex: '1 1 180px' }}>
                Username
                <input className="input" value={staging.username} onChange={(e) => setStaging({ ...staging, username: e.target.value })} placeholder={a.basicAuth?.username ?? ''} dir="ltr" />
              </label>
              <label className="field" style={{ flex: '1 1 180px' }}>
                Password
                <input className="input" type="password" autoComplete="new-password" value={staging.password} onChange={(e) => setStaging({ ...staging, password: e.target.value })} dir="ltr" />
              </label>
              <button className="btn sm" disabled={busy !== null || !staging.username.trim() || !staging.password}>
                {busy === 'staging' ? <Loader2 size={13} className="spin" /> : null} {a.basicAuth ? 'Replace' : 'Save'}
              </button>
              {a.basicAuth ? (
                <button type="button" className="btn ghost sm danger" disabled={busy !== null} onClick={() => twice('staging-off', () => void act('staging-off', () => api.removeStagingPassword(projectId), 'Staging password removed'))}>
                  <Trash2 size={13} /> {confirm === 'staging-off' ? 'Remove?' : 'Remove'}
                </button>
              ) : null}
            </form>
          </div>
        </div>
      )}
      {view}
    </Modal>
  );
}

function CopyLine({ label, value, onCopy }: { label: string; value: string; onCopy: (label: string, text: string) => Promise<void> }) {
  return (
    <div className="row" style={{ gap: 8 }}>
      <span className="faint" style={{ width: 84, flex: 'none', fontSize: 12.5 }}>
        {label}
      </span>
      <div className="code ellipsis" style={{ flex: 1, minWidth: 0 }} dir="ltr">
        {value}
      </div>
      <button type="button" className="btn ghost sm" title={`Copy ${label.toLowerCase()}`} onClick={() => void onCopy(label, value)}>
        <Copy size={12} />
      </button>
    </div>
  );
}
