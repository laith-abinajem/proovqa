import { inboxAddress } from '@proov/core/inbox';
import { CheckCircle2, Cookie, Copy, KeyRound, Loader2, Lock, Mail, Pencil, PlayCircle, ShieldCheck, Smartphone, Trash2, XCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, type LoginTest, type SiteLogin } from '../api.js';
import { ago, hostOf } from '../format.js';
import { Empty, Modal, Skeleton, useAsync, useCopy, useToast } from '../ui.js';

const KEEP_LABEL: Record<string, string> = { '1': '1 day', '7': '7 days', '30': '30 days', '90': '90 days', none: 'Until I delete it' };

interface Draft {
  role: string;
  loginUrl: string;
  username: string;
  password: string;
  /** Authenticator setup key (two-step login); empty keeps the saved one when editing. */
  totp: string;
  /** Editing a login that has a saved setup key. */
  hasTotp: boolean;
  removeTotp: boolean;
  /** Sign-in codes or links come by email to the login's Proov inbox address. */
  emailLogin: boolean;
  /** Proov logs in with a password, or uses a pasted signed-in session (Google / Microsoft). */
  kind: 'password' | 'session';
  /** The pasted session; empty keeps the saved one when editing a saved session. */
  session: string;
  /** Editing: how the login signed in when it was saved. */
  savedKind?: 'password' | 'session';
  /** Days to keep, 'none' (until deleted) or 'current' (editing: keep the saved date). */
  keep: string;
  /** Editing: the saved deletion date. */
  deleteAfter?: string | null;
  /** Editing a saved role: an empty password keeps the saved one. */
  editing: boolean;
}

const blank = (origin: string, taken: string[], loginUrl?: string): Draft => ({
  role: taken.includes('customer') ? (taken.includes('admin') ? '' : 'admin') : 'customer',
  loginUrl: loginUrl ?? `${origin.replace(/\/+$/, '')}/login`,
  username: '',
  password: '',
  totp: '',
  hasTotp: false,
  removeTotp: false,
  emailLogin: false,
  kind: 'password',
  session: '',
  keep: '30',
  editing: false,
});

/** A site's test logins: add one per role, test it, see what Proov sees once logged in. */
export function LoginsDialog({
  projectId,
  origin,
  onVerify,
  onClose,
  loginUrl,
}: {
  projectId: string;
  origin: string;
  onVerify: () => void;
  onClose: () => void;
  /** A login page Proov already found: the dialog opens with a new login for it. */
  loginUrl?: string;
}) {
  const toast = useToast();
  const res = useAsync(() => api.logins(projectId), [projectId]);
  const list = res.data?.logins ?? [];
  const [draft, setDraft] = useState<Draft | null>(loginUrl ? blank(origin, [], loginUrl) : null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, LoginTest>>({});
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const keep = draft.keep === 'current' ? {} : { keepDays: draft.keep === 'none' ? null : Number(draft.keep) };
      const saved = await api.saveLogin(
        projectId,
        draft.kind === 'session'
          ? { role: draft.role.trim(), loginUrl: draft.loginUrl.trim(), username: draft.username.trim(), kind: 'session', ...(draft.session.trim() ? { session: draft.session } : {}), ...keep }
          : {
              role: draft.role.trim(),
              loginUrl: draft.loginUrl.trim(),
              username: draft.username.trim(),
              kind: 'password',
              ...(draft.password ? { password: draft.password } : {}),
              ...(draft.totp.trim() ? { totp: draft.totp.trim() } : draft.removeTotp ? { totp: null } : {}),
              emailLogin: draft.emailLogin,
              ...keep,
            },
      );
      setDraft(null);
      res.reload();
      toast(`Login "${saved.role}" saved`);
      await test(saved);
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setSaving(false);
    }
  };

  const test = async (l: SiteLogin) => {
    setTesting(l.id);
    try {
      const r = await api.testLogin(projectId, l.id);
      setResults((x) => ({ ...x, [l.id]: r }));
      res.reload();
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setTesting(null);
    }
  };

  const remove = async (l: SiteLogin) => {
    if (confirmDelete !== l.id) {
      setConfirmDelete(l.id);
      return;
    }
    try {
      await api.deleteLogin(projectId, l.id);
      setConfirmDelete(null);
      res.reload();
      toast(`Login "${l.role}" deleted`);
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  const edit = (l: SiteLogin) =>
    setDraft({
      role: l.role,
      loginUrl: l.loginUrl,
      username: l.username,
      password: '',
      totp: '',
      hasTotp: l.authenticator,
      removeTotp: false,
      emailLogin: l.emailLogin,
      kind: l.kind,
      savedKind: l.kind,
      session: '',
      keep: 'current',
      deleteAfter: l.deleteAfter,
      editing: true,
    });

  return (
    <Modal title={`Test logins · ${hostOf(origin)}`} onClose={onClose} wide>
      <p className="muted" style={{ marginTop: 0 }}>
        Give Proov a <b>test account</b> for each kind of user (customer, admin, staff) and every scan also tests the pages behind the login.
      </p>
      <div className="callout info row" style={{ alignItems: 'flex-start', gap: 10, marginBottom: 16 }}>
        <ShieldCheck size={16} style={{ flex: 'none', marginTop: 2 }} />
        <span>
          Use a test account, never your own. Passwords are encrypted, used only to log in during scans, and never shown again. While logged in, Proov never opens log-out links or links
          that cancel, delete or remove, never clicks “Log out”, and on a live site sends no changes at all.
        </span>
      </div>

      {res.loading && !res.data ? (
        <Skeleton h={120} />
      ) : res.data?.blocked ? (
        <div className="callout row" style={{ gap: 10 }}>
          <span style={{ flex: 1 }}>{res.data.blocked}</span>
          <button className="btn sm" onClick={onVerify}>
            Verify ownership
          </button>
        </div>
      ) : (
        <>
          <div className="panel list">
            {list.length ? (
              list.map((l) => {
                const r = results[l.id];
                return (
                  <div key={l.id} className="item" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8, padding: '12px 14px' }}>
                    <div className="row" style={{ gap: 10 }}>
                      <div className="icon-tile">
                        <Lock size={15} />
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="row" style={{ gap: 8 }}>
                          <b>{l.role}</b>
                          <LoginStatus l={l} />
                          {l.kind === 'session' ? (
                            <span className="badge" title="A pasted signed-in session (for Google / Microsoft sign-in). Proov cannot renew it: paste a new one when it expires.">
                              <Cookie size={11} /> saved session{l.sessionExpiresAt ? ` · until ${new Date(l.sessionExpiresAt).toLocaleDateString()}` : ''}
                            </span>
                          ) : null}
                          {l.emailLogin ? (
                            <span className="badge" title={`Sign-in codes or links come by email to ${l.inboxAddress ?? 'the Proov inbox'}`}>
                              <Mail size={11} /> email sign-in
                            </span>
                          ) : null}
                          {l.authenticator ? (
                            <span className="badge" title="Two-step login: Proov types the code from the saved authenticator setup key">
                              <Smartphone size={11} /> 2-step
                            </span>
                          ) : null}
                        </div>
                        <div className="faint ellipsis" style={{ fontSize: 12.5 }} dir="ltr">
                          {l.username} · {l.loginUrl}
                        </div>
                      </div>
                      <button className="btn sm" onClick={() => void test(l)} disabled={testing !== null}>
                        {testing === l.id ? <Loader2 size={13} className="spin" /> : <PlayCircle size={13} />} Test login
                      </button>
                      <button className="btn ghost sm" title="Edit" aria-label={`Edit ${l.role}`} onClick={() => edit(l)}>
                        <Pencil size={13} />
                      </button>
                      <button className="btn ghost sm danger" title="Delete" aria-label={`Delete ${l.role}`} onClick={() => void remove(l)}>
                        {confirmDelete === l.id ? 'Delete?' : <Trash2 size={13} />}
                      </button>
                    </div>
                    {l.passwordReadable === false ? <div className="callout">The password was saved under an older vault key. Edit this login and enter it again.</div> : null}
                    {l.lastOk === false && l.lastMessage && !r ? <div className="callout">{l.lastMessage}</div> : null}
                    {r ? <TestResult r={r} /> : null}
                    <div className="faint" style={{ fontSize: 12 }}>
                      {l.lastUsedAt ? `Last used ${ago(l.lastUsedAt)}` : 'Not used yet'} · {l.deleteAfter ? `deleted automatically ${new Date(l.deleteAfter).toLocaleDateString()}` : 'kept until you delete it'}
                    </div>
                  </div>
                );
              })
            ) : (
              <Empty icon={<KeyRound size={18} />} title="No test logins yet">
                Scans test what a visitor sees. Add a test login to test the account area too.
              </Empty>
            )}
          </div>

          {draft ? (
            <LoginForm
              draft={draft}
              setDraft={setDraft}
              saving={saving}
              onSave={() => void save()}
              onCancel={() => setDraft(null)}
              inboxFor={res.data?.inbox ? (role: string) => inboxAddress(projectId, role, res.data!.inbox!.domain) : null}
            />
          ) : (
            <div className="row" style={{ marginTop: 14 }}>
              <span className="sp" />
              <button className="btn primary" onClick={() => setDraft(blank(origin, list.map((l) => l.role)))}>
                <KeyRound size={14} /> Add a test login
              </button>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}

function LoginStatus({ l }: { l: SiteLogin }) {
  if (l.lastOk === true) {
    return (
      <span className="badge v-ready">
        <CheckCircle2 size={11} /> works
      </span>
    );
  }
  if (l.lastOk === false) {
    return (
      <span className="badge v-not-ready">
        <XCircle size={11} /> failed
      </span>
    );
  }
  return <span className="badge">not tried yet</span>;
}

function TestResult({ r }: { r: LoginTest }) {
  return (
    <div className={r.ok ? 'callout info' : 'callout'}>
      <div className="row" style={{ gap: 8 }}>
        {r.ok ? <CheckCircle2 size={14} color="var(--verdict-ready)" /> : <XCircle size={14} color="var(--verdict-not-ready)" />}
        <span style={{ flex: 1 }}>{r.message}</span>
        <span className="faint num">{(r.ms / 1000).toFixed(1)} s</span>
      </div>
      {r.shotSrc ? (
        <>
          <div className="eyebrow" style={{ margin: '10px 0 6px' }}>
            What Proov sees after logging in
          </div>
          <div className="shot-frame" style={{ maxHeight: 260, overflow: 'auto' }}>
            <img src={r.shotSrc} alt="The first page after logging in" />
          </div>
        </>
      ) : null}
    </div>
  );
}

function LoginForm({
  draft,
  setDraft,
  saving,
  onSave,
  onCancel,
  inboxFor,
}: {
  draft: Draft;
  setDraft: (d: Draft) => void;
  saving: boolean;
  onSave: () => void;
  onCancel: () => void;
  /** The Proov inbox address for a role; null when this server has no test inbox. */
  inboxFor: ((role: string) => string) | null;
}) {
  const { copy, view } = useCopy();
  const address = inboxFor && draft.role.trim() ? inboxFor(draft.role.trim()) : null;
  const ref = useRef<HTMLFormElement>(null);
  // The form opens under the list: bring it into view inside the scrolling dialog.
  useEffect(() => ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), []);
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value });
  // A site that signs in by email only has no password.
  const ready =
    draft.kind === 'session'
      ? draft.role.trim() && draft.loginUrl.trim() && (draft.session.trim() || draft.savedKind === 'session')
      : // A site that signs in by email only has no password.
        draft.role.trim() && draft.loginUrl.trim() && draft.username.trim() && ((draft.editing && draft.savedKind === 'password') || draft.password || draft.emailLogin);
  return (
    <form
      ref={ref}
      className="panel panel-pad stack"
      style={{ gap: 12, marginTop: 14 }}
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) onSave();
      }}
    >
      <div className="row wrap" style={{ gap: 10 }}>
        <div className="eyebrow">{draft.editing ? `Edit "${draft.role}"` : 'New test login'}</div>
        <span className="sp" />
        <span className="seg" role="radiogroup" aria-label="How this account signs in">
          <button type="button" className={draft.kind === 'password' ? 'on' : ''} aria-pressed={draft.kind === 'password'} onClick={() => setDraft({ ...draft, kind: 'password' })}>
            Password
          </button>
          <button type="button" className={draft.kind === 'session' ? 'on' : ''} aria-pressed={draft.kind === 'session'} onClick={() => setDraft({ ...draft, kind: 'session', ...(!draft.editing ? { loginUrl: draft.loginUrl.replace(/\/login\/?$/, '/') } : {}) })}>
            Google / Microsoft sign-in
          </button>
        </span>
      </div>
      {draft.kind === 'session' ? (
        <SessionFields draft={draft} setDraft={setDraft} />
      ) : (
        <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
        <label className="field">
          Kind of account
          <input
            className="input"
            value={draft.role}
            onChange={(e) => {
              // The username follows the role's Proov address while it is still the filled-in one.
              const role = e.target.value;
              const auto = draft.emailLogin && inboxFor && (!draft.username.trim() || draft.username === inboxFor(draft.role.trim()));
              setDraft({ ...draft, role, ...(auto && role.trim() ? { username: inboxFor(role.trim()) } : {}) });
            }}
            placeholder="customer, admin, staff…"
            disabled={draft.editing}
            maxLength={30}
          />
        </label>
        <label className="field">
          Login page
          <input className="input mono" value={draft.loginUrl} onChange={set('loginUrl')} placeholder="https://yoursite.com/login" dir="ltr" spellCheck={false} />
        </label>
        <label className="field">
          Username or email
          <input className="input" value={draft.username} onChange={set('username')} autoComplete="off" dir="ltr" spellCheck={false} />
        </label>
        <label className="field">
          Password
          <input
            className="input"
            type="password"
            value={draft.password}
            onChange={set('password')}
            autoComplete="new-password"
            placeholder={draft.editing ? 'Leave empty to keep the saved password' : draft.emailLogin ? 'Leave empty if the site signs in by email only' : ''}
            dir="ltr"
          />
        </label>
        <label className="field">
          Authenticator key (optional)
          <input
            className="input"
            type="password"
            value={draft.totp}
            onChange={set('totp')}
            autoComplete="off"
            placeholder={draft.hasTotp && !draft.removeTotp ? 'Saved — leave empty to keep it' : 'e.g. JBSW Y3DP EHPK 3PXP …'}
            disabled={draft.removeTotp}
            dir="ltr"
            spellCheck={false}
          />
        </label>
        <label className="field">
          Keep this login
          <select className="select" value={draft.keep} onChange={set('keep')}>
            {draft.editing ? (
              <option value="current">{draft.deleteAfter ? `Until ${new Date(draft.deleteAfter).toLocaleDateString()} (as now)` : 'Until I delete it (as now)'}</option>
            ) : null}
            {Object.entries(KEEP_LABEL).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="faint" style={{ fontSize: 12.5 }}>
        <Smartphone size={12} style={{ verticalAlign: '-2px' }} /> If this account asks for a code from an authenticator app (Google Authenticator, Authy, 1Password…), open its two-step
        settings on the site, choose <i>“Can't scan the QR code?”</i> and paste the setup key — or the otpauth:// link — here. Proov then makes the same code the phone app would. Codes sent
        by text message are not supported yet.
        {draft.hasTotp ? (
          <label className="row" style={{ gap: 6, marginTop: 8 }}>
            <input type="checkbox" checked={draft.removeTotp} onChange={(e) => setDraft({ ...draft, removeTotp: e.target.checked, totp: '' })} /> Remove the saved setup key
          </label>
        ) : null}
      </div>
      <div className="panel panel-pad stack" style={{ gap: 8, background: 'var(--raised)' }}>
        <label className="row" style={{ gap: 8 }}>
          <input
            type="checkbox"
            checked={draft.emailLogin}
            disabled={!inboxFor}
            onChange={(e) => setDraft({ ...draft, emailLogin: e.target.checked, ...(e.target.checked && !draft.username.trim() && address ? { username: address } : {}) })}
          />
          <Mail size={14} /> Sign-in codes or links come by email
        </label>
        {!inboxFor ? (
          <div className="faint" style={{ fontSize: 12.5 }}>
            Email sign-in needs the Proov test inbox, which is not set up on this server yet.
          </div>
        ) : draft.emailLogin ? (
          <div className="faint" style={{ fontSize: 12.5 }}>
            {address ? (
              <>
                Register this test account with the email{' '}
                <span className="mono" style={{ color: 'var(--text)' }} dir="ltr">
                  {address}
                </span>{' '}
                <button type="button" className="btn ghost sm" title="Copy the address" onClick={() => void copy('Address', address)}>
                  <Copy size={12} />
                </button>{' '}
                (or forward the site's sign-in emails to it). Proov reads the code or sign-in link the site sends there, uses it once and deletes the email. For sites without
                passwords, leave the password empty.
              </>
            ) : (
              'Name the kind of account first: each one gets its own Proov inbox address.'
            )}
          </div>
        ) : (
          <div className="faint" style={{ fontSize: 12.5 }}>
            Turn this on when the site emails a one-time code after the password, or signs in with an emailed link instead of a password.
          </div>
        )}
      </div>
        </>
      )}
      {view}
      <div className="row">
        <span className="faint" style={{ fontSize: 12.5 }}>
          Saving tests the login right away.
        </span>
        <span className="sp" />
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn primary" disabled={!ready || saving}>
          {saving ? <Loader2 size={14} className="spin" /> : null} Save and test
        </button>
      </div>
    </form>
  );
}

const KEEP_SELECT = (draft: Draft, onChange: (v: string) => void) => (
  <select className="select" value={draft.keep} onChange={(e) => onChange(e.target.value)}>
    {draft.editing ? <option value="current">{draft.deleteAfter ? `Until ${new Date(draft.deleteAfter).toLocaleDateString()} (as now)` : 'Until I delete it (as now)'}</option> : null}
    {Object.entries(KEEP_LABEL).map(([v, label]) => (
      <option key={v} value={v}>
        {label}
      </option>
    ))}
  </select>
);

/** A pasted signed-in session, for sites whose only sign-in is Google, Microsoft or another
 *  identity provider — Proov never automates those providers' login pages. */
function SessionFields({ draft, setDraft }: { draft: Draft; setDraft: (d: Draft) => void }) {
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value });
  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
        <label className="field">
          Kind of account
          <input className="input" value={draft.role} onChange={set('role')} placeholder="customer, admin, staff…" disabled={draft.editing} maxLength={30} />
        </label>
        <label className="field">
          A page only this account can open
          <input className="input mono" value={draft.loginUrl} onChange={set('loginUrl')} placeholder="https://yoursite.com/dashboard" dir="ltr" spellCheck={false} />
        </label>
        <label className="field">
          Account (optional label)
          <input className="input" value={draft.username} onChange={set('username')} placeholder="e.g. qa@company.com (Google)" dir="ltr" />
        </label>
        <label className="field">
          Keep this login
          {KEEP_SELECT(draft, (v) => setDraft({ ...draft, keep: v }))}
        </label>
      </div>
      <label className="field">
        Signed-in session
        <textarea
          className="input mono"
          rows={4}
          value={draft.session}
          onChange={set('session')}
          placeholder={draft.savedKind === 'session' ? 'Saved — paste a new one only when it has expired' : 'Paste the cookie export (JSON) or the Cookie header here'}
          spellCheck={false}
          dir="ltr"
          style={{ resize: 'vertical' }}
        />
      </label>
      <div className="faint" style={{ fontSize: 12.5 }}>
        <Cookie size={12} style={{ verticalAlign: '-2px' }} /> For sites whose only sign-in is <b>Google, Microsoft</b> or another provider — Proov never automates their login pages. In
        your browser, sign in to the site with the <b>test account</b>, then copy its session: with the Cookie-Editor extension (Export → JSON), or in the developer tools (Network → any
        request to the site → Request headers → Cookie). Proov keeps only this site's cookies, encrypts them, and cannot renew them: when the session ends, the scan says so and you paste a
        new one. A session is as powerful as the account — never paste your own.
      </div>
    </>
  );
}
