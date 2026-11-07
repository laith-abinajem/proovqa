import { inboxAddress } from '@proov/core/inbox';
import { CheckCircle2, Cookie, Copy, KeyRound, Loader2, Lock, Mail, Pencil, PlayCircle, ShieldCheck, Smartphone, Trash2, XCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, type LoginTest, type SiteLogin } from '../api.js';
import { ago, dateText, hostOf } from '../format.js';
import { tr } from '../i18n.js';
import { Empty, Modal, Skeleton, useAsync, useCopy, useToast } from '../ui.js';

const KEEP_LABEL = (): Record<string, string> => ({
  '1': tr('1 day', 'يوم واحد'),
  '7': tr('7 days', '7 أيام'),
  '30': tr('30 days', '30 يومًا'),
  '90': tr('90 days', '90 يومًا'),
  none: tr('Until I delete it', 'حتى أحذفه'),
});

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
  /** After signing in, the workspace, organization or branch to choose. */
  entryChoice: string;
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
  entryChoice: '',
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
      const who = { role: draft.role.trim(), loginUrl: draft.loginUrl.trim(), username: draft.username.trim(), entryChoice: draft.entryChoice.trim() || null };
      const saved = await api.saveLogin(
        projectId,
        draft.kind === 'session'
          ? { ...who, kind: 'session', ...(draft.session.trim() ? { session: draft.session } : {}), ...keep }
          : {
              ...who,
              kind: 'password',
              ...(draft.password ? { password: draft.password } : {}),
              ...(draft.totp.trim() ? { totp: draft.totp.trim() } : draft.removeTotp ? { totp: null } : {}),
              emailLogin: draft.emailLogin,
              ...keep,
            },
      );
      setDraft(null);
      res.reload();
      toast(tr(`Login "${saved.role}" saved`, `تم حفظ حساب "${saved.role}"`));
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
      toast(tr(`Login "${l.role}" deleted`, `تم حذف حساب "${l.role}"`));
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
      entryChoice: l.entryChoice ?? '',
      kind: l.kind,
      savedKind: l.kind,
      session: '',
      keep: 'current',
      deleteAfter: l.deleteAfter,
      editing: true,
    });

  return (
    <Modal title={tr(`Test logins · ${hostOf(origin)}`, `حسابات الاختبار · ${hostOf(origin)}`)} onClose={onClose} wide>
      <p className="muted" style={{ marginTop: 0 }}>
        {tr('Give Proov a ', 'امنح Proov ')}
        <b>{tr('test account', 'حساب اختبار')}</b>
        {tr(
          ' for each kind of user (customer, admin, staff) and every scan also tests the pages behind the login.',
          ' لكل نوع من المستخدمين (عميل، مسؤول، موظف)، وسيختبر كل فحص أيضًا الصفحات التي تتطلب تسجيل الدخول.',
        )}
      </p>
      <div className="callout info row" style={{ alignItems: 'flex-start', gap: 10, marginBottom: 16 }}>
        <ShieldCheck size={16} style={{ flex: 'none', marginTop: 2 }} />
        <span>
          {tr(
            'Use a test account, never your own. Passwords are encrypted, used only to log in during scans, and never shown again. While logged in, Proov never opens log-out links or links that cancel, delete or remove, never clicks “Log out”, and on a live site sends no changes at all.',
            'استخدم حساب اختبار، وليس حسابك الشخصي أبدًا. كلمات المرور مشفّرة، ولا تُستخدم إلا لتسجيل الدخول أثناء الفحص، ولا تُعرض مرة أخرى. بعد تسجيل الدخول، لا يفتح Proov روابط تسجيل الخروج ولا الروابط التي تُلغي أو تحذف أو تُزيل، ولا ينقر على «تسجيل الخروج» أبدًا، ولا يُرسل أي تغييرات إلى الموقع المباشر.',
          )}
        </span>
      </div>

      {res.loading && !res.data ? (
        <Skeleton h={120} />
      ) : res.data?.blocked ? (
        <div className="callout row" style={{ gap: 10 }}>
          <span style={{ flex: 1 }}>{res.data.blocked}</span>
          <button className="btn sm" onClick={onVerify}>
            {tr('Verify ownership', 'إثبات الملكية')}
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
                            <span
                              className="badge"
                              title={tr(
                                'A pasted signed-in session (for Google / Microsoft sign-in). Proov cannot renew it: paste a new one when it expires.',
                                'جلسة دخول ملصقة (للدخول عبر Google / Microsoft). لا يستطيع Proov تجديدها: الصق جلسة جديدة عند انتهائها.',
                              )}
                            >
                              <Cookie size={11} /> {tr('saved session', 'جلسة محفوظة')}
                              {l.sessionExpiresAt
                                ? tr(` · until ${dateText(l.sessionExpiresAt)}`, ` · حتى ${dateText(l.sessionExpiresAt)}`)
                                : ''}
                            </span>
                          ) : null}
                          {l.emailLogin ? (
                            <span
                              className="badge"
                              title={tr(
                                `Sign-in codes or links come by email to ${l.inboxAddress ?? 'the Proov inbox'}`,
                                `تصل رموز الدخول أو روابطه بالبريد إلى ${l.inboxAddress ?? 'صندوق بريد Proov'}`,
                              )}
                            >
                              <Mail size={11} /> {tr('email sign-in', 'دخول بالبريد')}
                            </span>
                          ) : null}
                          {l.authenticator ? (
                            <span className="badge" title={tr('Two-step login: Proov types the code from the saved authenticator setup key', 'تحقق بخطوتين: يُدخل Proov الرمز من مفتاح إعداد المصادقة المحفوظ')}>
                              <Smartphone size={11} /> {tr('2-step', 'تحقق بخطوتين')}
                            </span>
                          ) : null}
                        </div>
                        <div className="faint ellipsis" style={{ fontSize: 12.5 }} dir="ltr">
                          {l.username} · {l.loginUrl}
                        </div>
                      </div>
                      <button className="btn sm" onClick={() => void test(l)} disabled={testing !== null}>
                        {testing === l.id ? <Loader2 size={13} className="spin" /> : <PlayCircle size={13} />} {tr('Test login', 'اختبار الدخول')}
                      </button>
                      <button className="btn ghost sm" title={tr('Edit', 'تعديل')} aria-label={tr(`Edit ${l.role}`, `تعديل ${l.role}`)} onClick={() => edit(l)}>
                        <Pencil size={13} />
                      </button>
                      <button className="btn ghost sm danger" title={tr('Delete', 'حذف')} aria-label={tr(`Delete ${l.role}`, `حذف ${l.role}`)} onClick={() => void remove(l)}>
                        {confirmDelete === l.id ? tr('Delete?', 'حذف؟') : <Trash2 size={13} />}
                      </button>
                    </div>
                    {l.passwordReadable === false ? (
                      <div className="callout">
                        {tr('The password was saved under an older vault key. Edit this login and enter it again.', 'حُفظت كلمة المرور بمفتاح خزنة قديم. عدّل هذا الحساب وأدخلها من جديد.')}
                      </div>
                    ) : null}
                    {l.lastOk === false && l.lastMessage && !r ? <div className="callout">{l.lastMessage}</div> : null}
                    {r ? <TestResult r={r} /> : null}
                    <div className="faint" style={{ fontSize: 12 }}>
                      {l.lastUsedAt ? tr(`Last used ${ago(l.lastUsedAt)}`, `آخر استخدام ${ago(l.lastUsedAt)}`) : tr('Not used yet', 'لم يُستخدم بعد')} ·{' '}
                      {l.deleteAfter
                        ? tr(`deleted automatically ${dateText(l.deleteAfter)}`, `يُحذف تلقائيًا في ${dateText(l.deleteAfter)}`)
                        : tr('kept until you delete it', 'يبقى حتى تحذفه')}
                    </div>
                  </div>
                );
              })
            ) : (
              <Empty icon={<KeyRound size={18} />} title={tr('No test logins yet', 'لا توجد حسابات اختبار بعد')}>
                {tr('Scans test what a visitor sees. Add a test login to test the account area too.', 'تختبر الفحوصات ما يراه الزائر. أضف حساب اختبار لاختبار منطقة الحساب أيضًا.')}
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
                <KeyRound size={14} /> {tr('Add a test login', 'إضافة حساب اختبار')}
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
        <CheckCircle2 size={11} /> {tr('works', 'يعمل')}
      </span>
    );
  }
  if (l.lastOk === false) {
    return (
      <span className="badge v-not-ready">
        <XCircle size={11} /> {tr('failed', 'فشل')}
      </span>
    );
  }
  return <span className="badge">{tr('not tried yet', 'لم يُجرَّب بعد')}</span>;
}

function TestResult({ r }: { r: LoginTest }) {
  return (
    <div className={r.ok ? 'callout info' : 'callout'}>
      <div className="row" style={{ gap: 8 }}>
        {r.ok ? <CheckCircle2 size={14} color="var(--verdict-ready)" /> : <XCircle size={14} color="var(--verdict-not-ready)" />}
        <span style={{ flex: 1 }}>{r.message}</span>
        <span className="faint num">
          {(r.ms / 1000).toFixed(1)} {tr('s', 'ث')}
        </span>
      </div>
      {r.shotSrc ? (
        <>
          <div className="eyebrow" style={{ margin: '10px 0 6px' }}>
            {tr('What Proov sees after logging in', 'ما يراه Proov بعد تسجيل الدخول')}
          </div>
          <div className="shot-frame" style={{ maxHeight: 260, overflow: 'auto' }}>
            <img src={r.shotSrc} alt={tr('The first page after logging in', 'أول صفحة بعد تسجيل الدخول')} />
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
  useEffect(() => {
    void ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, []);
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
        <div className="eyebrow">{draft.editing ? tr(`Edit "${draft.role}"`, `تعديل "${draft.role}"`) : tr('New test login', 'حساب اختبار جديد')}</div>
        <span className="sp" />
        <span className="seg" role="radiogroup" aria-label={tr('How this account signs in', 'طريقة دخول هذا الحساب')}>
          <button type="button" className={draft.kind === 'password' ? 'on' : ''} aria-pressed={draft.kind === 'password'} onClick={() => setDraft({ ...draft, kind: 'password' })}>
            {tr('Password', 'كلمة المرور')}
          </button>
          <button type="button" className={draft.kind === 'session' ? 'on' : ''} aria-pressed={draft.kind === 'session'} onClick={() => setDraft({ ...draft, kind: 'session', ...(!draft.editing ? { loginUrl: draft.loginUrl.replace(/\/login\/?$/, '/') } : {}) })}>
            {tr('Google / Microsoft sign-in', 'الدخول عبر Google / Microsoft')}
          </button>
        </span>
      </div>
      {draft.kind === 'session' ? (
        <SessionFields draft={draft} setDraft={setDraft} />
      ) : (
        <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
        <label className="field">
          {tr('Kind of account', 'نوع الحساب')}
          <input
            className="input"
            value={draft.role}
            onChange={(e) => {
              // The username follows the role's Proov address while it is still the filled-in one.
              const role = e.target.value;
              const auto = draft.emailLogin && inboxFor && (!draft.username.trim() || draft.username === inboxFor(draft.role.trim()));
              setDraft({ ...draft, role, ...(auto && role.trim() ? { username: inboxFor(role.trim()) } : {}) });
            }}
            placeholder={tr('customer, admin, staff…', 'عميل، مسؤول، موظف…')}
            disabled={draft.editing}
            maxLength={30}
          />
        </label>
        <label className="field">
          {tr('Login page', 'صفحة الدخول')}
          <input className="input mono" value={draft.loginUrl} onChange={set('loginUrl')} placeholder="https://yoursite.com/login" dir="ltr" spellCheck={false} />
        </label>
        <label className="field">
          {tr('Username or email', 'اسم المستخدم أو البريد الإلكتروني')}
          <input className="input" value={draft.username} onChange={set('username')} autoComplete="off" dir="ltr" spellCheck={false} />
        </label>
        <label className="field">
          {tr('Password', 'كلمة المرور')}
          <input
            className="input"
            type="password"
            value={draft.password}
            onChange={set('password')}
            autoComplete="new-password"
            placeholder={
              draft.editing
                ? tr('Leave empty to keep the saved password', 'اتركه فارغًا للإبقاء على كلمة المرور المحفوظة')
                : draft.emailLogin
                  ? tr('Leave empty if the site signs in by email only', 'اتركه فارغًا إذا كان الموقع يسجّل الدخول بالبريد فقط')
                  : ''
            }
            dir="ltr"
          />
        </label>
        <label className="field">
          {tr('Authenticator key (optional)', 'مفتاح المصادقة (اختياري)')}
          <input
            className="input"
            type="password"
            value={draft.totp}
            onChange={set('totp')}
            autoComplete="off"
            placeholder={draft.hasTotp && !draft.removeTotp ? tr('Saved — leave empty to keep it', 'محفوظ — اتركه فارغًا للإبقاء عليه') : tr('e.g. JBSW Y3DP EHPK 3PXP …', 'مثل JBSW Y3DP EHPK 3PXP …')}
            disabled={draft.removeTotp}
            dir="ltr"
            spellCheck={false}
          />
        </label>
        {ENTRY_CHOICE_FIELD(draft, set('entryChoice'))}
        <label className="field">
          {tr('Keep this login', 'الاحتفاظ بهذا الحساب')}
          <select className="select" value={draft.keep} onChange={set('keep')}>
            {draft.editing ? (
              <option value="current">
                {draft.deleteAfter
                  ? tr(`Until ${dateText(draft.deleteAfter)} (as now)`, `حتى ${dateText(draft.deleteAfter)} (كما هو الآن)`)
                  : tr('Until I delete it (as now)', 'حتى أحذفه (كما هو الآن)')}
              </option>
            ) : null}
            {Object.entries(KEEP_LABEL()).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="faint" style={{ fontSize: 12.5 }}>
        <Smartphone size={12} style={{ verticalAlign: '-2px' }} />{' '}
        {tr(
          'If this account asks for a code from an authenticator app (Google Authenticator, Authy, 1Password…), open its two-step settings on the site, choose ',
          'إذا طلب هذا الحساب رمزًا من تطبيق مصادقة (Google Authenticator أو Authy أو 1Password…)، فافتح إعدادات التحقق بخطوتين في الموقع، واختر ',
        )}
        <i>{tr("“Can't scan the QR code?”", '«لا يمكنك مسح رمز QR؟»')}</i>
        {tr(
          ' and paste the setup key — or the otpauth:// link — here. Proov then makes the same code the phone app would. Codes sent by text message are not supported yet.',
          ' ثم الصق مفتاح الإعداد — أو رابط otpauth:// — هنا. بعدها يُنشئ Proov الرمز نفسه الذي يُنشئه تطبيق الهاتف. الرموز المرسلة برسالة نصية غير مدعومة بعد.',
        )}
        {draft.hasTotp ? (
          <label className="row" style={{ gap: 6, marginTop: 8 }}>
            <input type="checkbox" checked={draft.removeTotp} onChange={(e) => setDraft({ ...draft, removeTotp: e.target.checked, totp: '' })} /> {tr('Remove the saved setup key', 'إزالة مفتاح الإعداد المحفوظ')}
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
          <Mail size={14} /> {tr('Sign-in codes or links come by email', 'تصل رموز الدخول أو روابطه بالبريد الإلكتروني')}
        </label>
        {!inboxFor ? (
          <div className="faint" style={{ fontSize: 12.5 }}>
            {tr('Email sign-in needs the Proov test inbox, which is not set up on this server yet.', 'يتطلب الدخول بالبريد صندوق بريد الاختبار في Proov، وهو غير مُعدّ على هذا الخادم بعد.')}
          </div>
        ) : draft.emailLogin ? (
          <div className="faint" style={{ fontSize: 12.5 }}>
            {address ? (
              <>
                {tr('Register this test account with the email', 'سجّل حساب الاختبار هذا بالبريد')}{' '}
                <span className="mono" style={{ color: 'var(--text)' }} dir="ltr">
                  {address}
                </span>{' '}
                <button type="button" className="btn ghost sm" title={tr('Copy the address', 'نسخ العنوان')} onClick={() => void copy(tr('Address', 'العنوان'), address)}>
                  <Copy size={12} />
                </button>{' '}
                {tr(
                  "(or forward the site's sign-in emails to it). Proov reads the code or sign-in link the site sends there, uses it once and deletes the email. For sites without passwords, leave the password empty.",
                  '(أو أعِد توجيه رسائل الدخول من الموقع إليه). يقرأ Proov الرمز أو رابط الدخول الذي يرسله الموقع إلى هذا العنوان، ويستخدمه مرة واحدة ثم يحذف الرسالة. للمواقع التي لا تستخدم كلمات مرور، اترك كلمة المرور فارغة.',
                )}
              </>
            ) : (
              tr('Name the kind of account first: each one gets its own Proov inbox address.', 'حدّد نوع الحساب أولًا: لكل نوع عنوان بريد خاص به في Proov.')
            )}
          </div>
        ) : (
          <div className="faint" style={{ fontSize: 12.5 }}>
            {tr(
              'Turn this on when the site emails a one-time code after the password, or signs in with an emailed link instead of a password.',
              'فعّل هذا الخيار إذا كان الموقع يرسل رمزًا لمرة واحدة بالبريد بعد كلمة المرور، أو يسجّل الدخول برابط يُرسل بالبريد بدلًا من كلمة المرور.',
            )}
          </div>
        )}
      </div>
        </>
      )}
      {view}
      <div className="row">
        <span className="faint" style={{ fontSize: 12.5 }}>
          {tr('Saving tests the login right away.', 'يُختبر الدخول فور الحفظ.')}
        </span>
        <span className="sp" />
        <button type="button" className="btn" onClick={onCancel}>
          {tr('Cancel', 'إلغاء')}
        </button>
        <button className="btn primary" disabled={!ready || saving}>
          {saving ? <Loader2 size={14} className="spin" /> : null} {tr('Save and test', 'حفظ واختبار')}
        </button>
      </div>
    </form>
  );
}

/** Where test data may go once signed in: nothing is sent to a workspace or branch the owner did not name. */
const ENTRY_CHOICE_FIELD = (draft: Draft, onChange: (e: { target: { value: string } }) => void) => (
  <label className="field">
    {tr('After signing in, choose (optional)', 'بعد تسجيل الدخول، اختر (اختياري)')}
    <input className="input" value={draft.entryChoice} onChange={onChange} autoComplete="off" spellCheck={false} placeholder={tr('The workspace or branch to test', 'مساحة العمل أو الفرع المطلوب اختباره')} />
    <span className="faint" style={{ fontSize: 11.5 }}>{tr('Test data is sent only to the one you name here.', 'لا تُرسل بيانات الاختبار إلا إلى ما تكتبه هنا.')}</span>
  </label>
);

const KEEP_SELECT = (draft: Draft, onChange: (v: string) => void) => (
  <select className="select" value={draft.keep} onChange={(e) => onChange(e.target.value)}>
    {draft.editing ? (
      <option value="current">
        {draft.deleteAfter
          ? tr(`Until ${dateText(draft.deleteAfter)} (as now)`, `حتى ${dateText(draft.deleteAfter)} (كما هو الآن)`)
          : tr('Until I delete it (as now)', 'حتى أحذفه (كما هو الآن)')}
      </option>
    ) : null}
    {Object.entries(KEEP_LABEL()).map(([v, label]) => (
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
          {tr('Kind of account', 'نوع الحساب')}
          <input className="input" value={draft.role} onChange={set('role')} placeholder={tr('customer, admin, staff…', 'عميل، مسؤول، موظف…')} disabled={draft.editing} maxLength={30} />
        </label>
        <label className="field">
          {tr('A page only this account can open', 'صفحة لا يفتحها إلا هذا الحساب')}
          <input className="input mono" value={draft.loginUrl} onChange={set('loginUrl')} placeholder="https://yoursite.com/dashboard" dir="ltr" spellCheck={false} />
        </label>
        <label className="field">
          {tr('Account (optional label)', 'الحساب (وصف اختياري)')}
          <input className="input" value={draft.username} onChange={set('username')} placeholder={tr('e.g. qa@company.com (Google)', 'مثل qa@company.com (Google)')} dir="ltr" />
        </label>
        {ENTRY_CHOICE_FIELD(draft, set('entryChoice'))}
        <label className="field">
          {tr('Keep this login', 'الاحتفاظ بهذا الحساب')}
          {KEEP_SELECT(draft, (v) => setDraft({ ...draft, keep: v }))}
        </label>
      </div>
      <label className="field">
        {tr('Signed-in session', 'جلسة الدخول')}
        <textarea
          className="input mono"
          rows={4}
          value={draft.session}
          onChange={set('session')}
          placeholder={
            draft.savedKind === 'session'
              ? tr('Saved — paste a new one only when it has expired', 'محفوظة — الصق جلسة جديدة فقط عند انتهائها')
              : tr('Paste the cookie export (JSON) or the Cookie header here', 'الصق ملفات تعريف الارتباط المُصدَّرة (JSON) أو ترويسة Cookie هنا')
          }
          spellCheck={false}
          dir="ltr"
          style={{ resize: 'vertical' }}
        />
      </label>
      <div className="faint" style={{ fontSize: 12.5 }}>
        <Cookie size={12} style={{ verticalAlign: '-2px' }} /> {tr('For sites whose only sign-in is ', 'للمواقع التي لا يُسجَّل الدخول إليها إلا عبر ')}
        <b>{tr('Google, Microsoft', 'Google أو Microsoft')}</b>
        {tr(
          ' or another provider — Proov never automates their login pages. In your browser, sign in to the site with the ',
          ' أو مزوّد آخر — لا يتعامل Proov آليًا مع صفحات الدخول الخاصة بها أبدًا. في متصفحك، سجّل الدخول إلى الموقع باستخدام ',
        )}
        <b>{tr('test account', 'حساب الاختبار')}</b>
        {tr(
          ", then copy its session: with the Cookie-Editor extension (Export → JSON), or in the developer tools (Network → any request to the site → Request headers → Cookie). Proov keeps only this site's cookies, encrypts them, and cannot renew them: when the session ends, the scan says so and you paste a new one. A session is as powerful as the account — never paste your own.",
          '، ثم انسخ جلسته: بإضافة Cookie-Editor (Export ثم JSON)، أو من أدوات المطوّر (Network، ثم أي طلب إلى الموقع، ثم Request headers، ثم Cookie). يحتفظ Proov بملفات تعريف الارتباط الخاصة بهذا الموقع فقط ويشفّرها، ولا يستطيع تجديدها: عند انتهاء الجلسة يُبلغك الفحص بذلك فتلصق جلسة جديدة. للجلسة صلاحيات الحساب نفسها — لا تلصق جلستك الشخصية أبدًا.',
        )}
      </div>
    </>
  );
}
