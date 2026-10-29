import { ExternalLink, Loader2, Send, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api, TRACKER_NAME, type Tracker } from '../api.js';
import { Modal, Skeleton, useAsync, useToast } from '../ui.js';

type Kind = Tracker['kind'];

const FIELDS: Record<Kind, { key: string; label: string; placeholder: string; secret?: boolean }[]> = {
  github: [
    { key: 'repo', label: 'Repository', placeholder: 'owner/name' },
    { key: 'token', label: 'Token', placeholder: 'github_pat_…', secret: true },
  ],
  jira: [
    { key: 'site', label: 'Jira address', placeholder: 'https://your-team.atlassian.net' },
    { key: 'project', label: 'Project key', placeholder: 'WEB' },
    { key: 'email', label: 'Account email', placeholder: 'you@company.com' },
    { key: 'token', label: 'API token', placeholder: 'ATATT…', secret: true },
    { key: 'issueType', label: 'Issue type (optional)', placeholder: 'Bug' },
  ],
  linear: [
    { key: 'team', label: 'Team key', placeholder: 'ENG' },
    { key: 'apiKey', label: 'API key', placeholder: 'lin_api_…', secret: true },
  ],
};

const HOW: Record<Kind, { text: string; link: string }> = {
  github: {
    text: 'Create a fine-grained token for this repository only, with "Issues: Read and write".',
    link: 'https://github.com/settings/personal-access-tokens/new',
  },
  jira: { text: 'Create an API token for the Jira account that should open the issues.', link: 'https://id.atlassian.com/manage-profile/security/api-tokens' },
  linear: { text: 'Create a personal API key (Settings → Security & access).', link: 'https://linear.app/settings/account/security' },
};

/** Connect a site to GitHub Issues, Jira or Linear, so findings can be sent there in one click. */
export function TrackerDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const toast = useToast();
  const res = useAsync(() => api.tracker(projectId), [projectId]);
  const [kind, setKind] = useState<Kind>('github');
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const connected = res.data?.tracker ?? null;
  const ready = FIELDS[kind].filter((f) => !f.label.includes('optional')).every((f) => values[f.key]?.trim());

  const connect = async () => {
    setBusy(true);
    try {
      const r = await api.connectTracker(projectId, { kind, ...values });
      toast(`Connected: ${r.tracker.label}`);
      setValues({});
      res.reload();
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };
  const disconnect = async () => {
    if (!confirm) return setConfirm(true);
    await api.disconnectTracker(projectId);
    setConfirm(false);
    res.reload();
    toast('Disconnected');
  };

  return (
    <Modal title="Issue tracker" onClose={onClose}>
      <p className="muted" style={{ marginTop: 0 }}>
        Send verified bugs straight to where your team works. Each problem becomes one issue — found again in a later scan, it links to the same issue instead of opening a new one.
      </p>
      {res.loading && !res.data ? (
        <Skeleton h={120} />
      ) : connected ? (
        <div className="panel panel-pad row" style={{ gap: 10 }}>
          <Send size={16} />
          <span style={{ flex: 1 }}>
            Connected to <b>{connected.label}</b>
          </span>
          <button className="btn ghost sm danger" onClick={() => void disconnect()}>
            <Trash2 size={13} /> {confirm ? 'Disconnect?' : 'Disconnect'}
          </button>
        </div>
      ) : (
        <form
          className="stack"
          style={{ gap: 12 }}
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready) void connect();
          }}
        >
          <span className="seg" role="radiogroup" aria-label="Tracker">
            {(Object.keys(FIELDS) as Kind[]).map((k) => (
              <button key={k} type="button" className={kind === k ? 'on' : ''} aria-pressed={kind === k} onClick={() => (setKind(k), setValues({}))}>
                {TRACKER_NAME[k]}
              </button>
            ))}
          </span>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
            {FIELDS[kind].map((f) => (
              <label key={f.key} className="field">
                {f.label}
                <input
                  className="input"
                  type={f.secret ? 'password' : 'text'}
                  autoComplete={f.secret ? 'new-password' : 'off'}
                  value={values[f.key] ?? ''}
                  placeholder={f.placeholder}
                  onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                  dir="ltr"
                  spellCheck={false}
                />
              </label>
            ))}
          </div>
          <div className="faint" style={{ fontSize: 12.5 }}>
            {HOW[kind].text}{' '}
            <a href={HOW[kind].link} target="_blank" rel="noreferrer">
              Open <ExternalLink size={11} />
            </a>{' '}
            The token is encrypted, used only to open issues, and never shown again. Proov checks it before saving.
          </div>
          <div className="row">
            <span className="sp" />
            <button className="btn primary" disabled={!ready || busy}>
              {busy ? <Loader2 size={14} className="spin" /> : null} Check and connect
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
