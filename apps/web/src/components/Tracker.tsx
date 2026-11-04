import { ExternalLink, Loader2, Send, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api, TRACKER_NAME, type Tracker } from '../api.js';
import { tr } from '../i18n.js';
import { Modal, Skeleton, useAsync, useToast } from '../ui.js';
import { TicketTests } from './TicketTests.js';

type Kind = Tracker['kind'];

const FIELDS: Record<Kind, { key: string; label: string; placeholder: string; secret?: boolean; optional?: boolean }[]> = {
  github: [
    { key: 'repo', get label() { return tr('Repository', 'المستودع'); }, placeholder: 'owner/name' },
    { key: 'token', get label() { return tr('Token', 'رمز الوصول'); }, placeholder: 'github_pat_…', secret: true },
  ],
  gitlab: [
    { key: 'project', get label() { return tr('Project', 'المشروع'); }, placeholder: 'group/name' },
    { key: 'token', get label() { return tr('Token', 'رمز الوصول'); }, placeholder: 'glpat-…', secret: true },
    { key: 'host', get label() { return tr('GitLab address (optional)', 'عنوان GitLab (اختياري)'); }, placeholder: 'https://gitlab.com', optional: true },
  ],
  jira: [
    { key: 'site', get label() { return tr('Jira address', 'عنوان Jira'); }, placeholder: 'https://your-team.atlassian.net' },
    { key: 'project', get label() { return tr('Project key', 'مفتاح المشروع'); }, placeholder: 'WEB' },
    { key: 'email', get label() { return tr('Account email', 'بريد الحساب'); }, placeholder: 'you@company.com' },
    { key: 'token', get label() { return tr('API token', 'رمز API'); }, placeholder: 'ATATT…', secret: true },
    { key: 'issueType', get label() { return tr('Issue type (optional)', 'نوع التذكرة (اختياري)'); }, placeholder: 'Bug', optional: true },
  ],
  linear: [
    { key: 'team', get label() { return tr('Team key', 'مفتاح الفريق'); }, placeholder: 'ENG' },
    { key: 'apiKey', get label() { return tr('API key', 'مفتاح API'); }, placeholder: 'lin_api_…', secret: true },
  ],
};

const HOW: Record<Kind, { text: string; link: string }> = {
  github: {
    get text() { return tr('Create a fine-grained token for this repository only, with "Issues: Read and write".', 'أنشئ رمز وصول من نوع fine-grained لهذا المستودع فقط، بصلاحية "Issues: Read and write".'); },
    link: 'https://github.com/settings/personal-access-tokens/new',
  },
  gitlab: {
    get text() { return tr('Create a project access token (Settings → Access tokens) with the "api" scope and the Reporter role or higher. For your own GitLab, fill in its address.', 'أنشئ رمز وصول للمشروع (Settings ← Access tokens) بصلاحية "api" ودور Reporter أو أعلى. وإن كان GitLab خاصاً بكم فاكتب عنوانه.'); },
    link: 'https://docs.gitlab.com/user/project/settings/project_access_tokens/',
  },
  jira: { get text() { return tr('Create an API token for the Jira account that should open the issues.', 'أنشئ رمز API لحساب Jira الذي سيفتح التذاكر.'); }, link: 'https://id.atlassian.com/manage-profile/security/api-tokens' },
  linear: { get text() { return tr('Create a personal API key (Settings → Security & access).', 'أنشئ مفتاح API شخصيًا (Settings ← Security & access).'); }, link: 'https://linear.app/settings/account/security' },
};

/** Connect a site to GitHub Issues, GitLab Issues, Jira or Linear, so findings can be sent there in one click. */
export function TrackerDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const toast = useToast();
  const res = useAsync(() => api.tracker(projectId), [projectId]);
  const [kind, setKind] = useState<Kind>('github');
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const connected = res.data?.tracker ?? null;
  const ready = FIELDS[kind].filter((f) => !f.optional).every((f) => values[f.key]?.trim());

  const connect = async () => {
    setBusy(true);
    try {
      const r = await api.connectTracker(projectId, { kind, ...values });
      toast(tr(`Connected: ${r.tracker.label}`, `تم الاتصال: ${r.tracker.label}`));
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
    toast(tr('Disconnected', 'تم قطع الاتصال'));
  };

  return (
    <Modal title={tr('Issue tracker', 'نظام تتبّع التذاكر')} onClose={onClose}>
      <p className="muted" style={{ marginTop: 0 }}>
        {tr(
          'Send verified bugs straight to where your team works. Each problem becomes one issue — found again in a later scan, it links to the same issue instead of opening a new one.',
          'أرسل الأخطاء المؤكَّدة مباشرةً إلى حيث يعمل فريقك. تتحول كل مشكلة إلى تذكرة واحدة — وإذا ظهرت مجددًا في فحص لاحق، تُربط بالتذكرة نفسها بدل فتح تذكرة جديدة.',
        )}
      </p>
      {res.loading && !res.data ? (
        <Skeleton h={120} />
      ) : connected ? (
        <>
          <div className="panel panel-pad row" style={{ gap: 10 }}>
            <Send size={16} />
            <span style={{ flex: 1 }}>
              {tr('Connected to', 'متصل بـ')} <b>{connected.label}</b>
            </span>
            <button className="btn ghost sm danger" onClick={() => void disconnect()}>
              <Trash2 size={13} /> {confirm ? tr('Disconnect?', 'قطع الاتصال؟') : tr('Disconnect', 'قطع الاتصال')}
            </button>
          </div>
          <TicketTests projectId={projectId} tracker={connected} />
        </>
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
          <span className="seg" role="radiogroup" aria-label={tr('Tracker', 'نظام التتبّع')}>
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
              {tr('Open', 'فتح')} <ExternalLink size={11} />
            </a>{' '}
            {tr('The token is encrypted, used only to open issues, and never shown again. Proov checks it before saving.', 'يُشفَّر الرمز ويُستخدم لفتح التذاكر فقط، ولن يُعرض مرة أخرى. يتحقق Proov منه قبل الحفظ.')}
          </div>
          <div className="row">
            <span className="sp" />
            <button className="btn primary" disabled={!ready || busy}>
              {busy ? <Loader2 size={14} className="spin" /> : null} {tr('Check and connect', 'تحقّق واربط')}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
