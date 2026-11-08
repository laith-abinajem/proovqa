import { Loader2 } from 'lucide-react';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api, type InviteInfo } from '../api.js';
import { tr } from '../i18n.js';
import { href, type Route } from '../router.js';
import { pendingScanTarget } from '../website-handoff.js';

/** Sign in, create an account, forgot password, set a new password — shown until someone is signed in. */
export function AccountPage({ route, onSignedIn }: { route: Route; onSignedIn: () => void }) {
  switch (route.name) {
    case 'signup':
      return <SignUp />;
    case 'forgot':
      return <Forgot />;
    case 'reset':
      return <Reset onSignedIn={onSignedIn} />;
    case 'verify':
      return <Verify onSignedIn={onSignedIn} />;
    case 'join':
      return <Join onSignedIn={onSignedIn} />;
    default:
      return <SignIn onSignedIn={onSignedIn} />;
  }
}

function Card({ title, children, foot }: { title: string; children: ReactNode; foot?: ReactNode }) {
  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 16 }}>
      <div className="panel" style={{ width: '100%', maxWidth: 400 }}>
        <div className="panel-pad stack" style={{ gap: 14 }}>
          <div className="row" style={{ gap: 10 }}>
            <span className="logo">P</span>
            <h1 style={{ fontSize: 17, margin: 0, fontWeight: 700 }}>{title}</h1>
          </div>
          {children}
        </div>
      </div>
      {foot ? <div className="faint" style={{ marginTop: 14, fontSize: 13 }}>{foot}</div> : null}
    </div>
  );
}

function useSubmit(run: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await run();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, submit };
}

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="stack" style={{ gap: 6, fontSize: 13 }}>
    <span className="muted">{label}</span>
    {children}
  </label>
);

const Submit = ({ busy, children }: { busy: boolean; children: ReactNode }) => (
  <button className="btn primary" type="submit" disabled={busy}>
    {busy ? <Loader2 size={14} className="spin" /> : null} {children}
  </button>
);

const Problem = ({ error }: { error: string | null }) => (error ? <div className="callout danger" role="alert">{error}</div> : null);

function SignIn({ onSignedIn }: { onSignedIn: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [ticket, setTicket] = useState<string | null>(null);
  const { busy, error, submit } = useSubmit(async () => {
    const r = await api.signIn(email, password);
    if (!r.ok) return setTicket(r.ticket);
    onSignedIn();
  });
  if (ticket) return <TwoStepCode ticket={ticket} onSignedIn={onSignedIn} />;
  return (
    <Card title={tr('Sign in to Proov', 'تسجيل الدخول إلى Proov')} foot={<a href={href({ name: 'signup' })}>{tr('No account yet? Create one', 'ليس لديك حساب؟ أنشئ حساباً')}</a>}>
      <form className="stack" style={{ gap: 12 }} onSubmit={(e) => void submit(e)}>
        <Field label={tr('Email', 'البريد الإلكتروني')}>
          <input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} dir="ltr" />
        </Field>
        <Field label={tr('Password', 'كلمة المرور')}>
          <input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} dir="ltr" />
        </Field>
        <Problem error={error} />
        <Submit busy={busy}>{tr('Sign in', 'تسجيل الدخول')}</Submit>
        <a href={href({ name: 'forgot' })} style={{ fontSize: 13 }}>
          {tr('Forgot your password?', 'نسيت كلمة المرور؟')}
        </a>
      </form>
    </Card>
  );
}

function SignUp() {
  const [toScan] = useState(pendingScanTarget);
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [sent, setSent] = useState(false);
  const { busy, error, submit } = useSubmit(async () => {
    await api.signUp({ email, ...(company ? { company } : {}) });
    setSent(true);
  });
  if (sent) {
    return (
      <Card title={tr('Check your email', 'تحقّق من بريدك الإلكتروني')} foot={<a href={href({ name: 'signin' })}>{tr('Back to sign in', 'العودة إلى تسجيل الدخول')}</a>}>
        <div>{tr(`We sent a link to ${email}. Open it to confirm your email and choose your password.`, `أرسلنا رابطاً إلى ${email}. افتحه لتأكيد بريدك واختيار كلمة المرور.`)}</div>
      </Card>
    );
  }
  return (
    <Card title={tr('Create your Proov account', 'أنشئ حسابك في Proov')} foot={<a href={href({ name: 'signin' })}>{tr('Already have an account? Sign in', 'لديك حساب؟ سجّل الدخول')}</a>}>
      <form className="stack" style={{ gap: 12 }} onSubmit={(e) => void submit(e)}>
        {toScan ? (
          <div className="muted" style={{ fontSize: 13 }}>
            {tr('Once your email is confirmed, Proov opens with this address ready to scan:', 'بعد تأكيد بريدك يفتح Proov وهذا العنوان جاهز للفحص:')}{' '}
            <b dir="ltr">{toScan}</b>
          </div>
        ) : null}
        <Field label={tr('Company or team', 'الشركة أو الفريق')}>
          <input className="input" autoComplete="organization" value={company} onChange={(e) => setCompany(e.target.value)} />
        </Field>
        <Field label={tr('Work email', 'بريد العمل')}>
          <input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} dir="ltr" />
        </Field>
        <Problem error={error} />
        <Submit busy={busy}>{tr('Create account', 'إنشاء الحساب')}</Submit>
        <div className="faint" style={{ fontSize: 12.5 }}>{tr('You choose your password on the link we email you.', 'تختار كلمة المرور من الرابط الذي نرسله إلى بريدك.')}</div>
      </form>
    </Card>
  );
}

function Forgot() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const { busy, error, submit } = useSubmit(async () => {
    await api.forgot(email);
    setSent(true);
  });
  return (
    <Card title={tr('Set a new password', 'تعيين كلمة مرور جديدة')} foot={<a href={href({ name: 'signin' })}>{tr('Back to sign in', 'العودة إلى تسجيل الدخول')}</a>}>
      {sent ? (
        <div>{tr(`If ${email} has an account, we sent it a link to set a new password.`, `إن كان للعنوان ${email} حساب، فقد أرسلنا إليه رابطاً لتعيين كلمة مرور جديدة.`)}</div>
      ) : (
        <form className="stack" style={{ gap: 12 }} onSubmit={(e) => void submit(e)}>
          <Field label={tr('Email', 'البريد الإلكتروني')}>
            <input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} dir="ltr" />
          </Field>
          <Problem error={error} />
          <Submit busy={busy}>{tr('Send me a link', 'أرسل لي رابطاً')}</Submit>
        </form>
      )}
    </Card>
  );
}

function Reset({ onSignedIn }: { onSignedIn: () => void }) {
  const token = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('token') ?? '';
  const [password, setPassword] = useState('');
  const { busy, error, submit } = useSubmit(async () => {
    await api.resetPassword(token, password);
    window.location.hash = '#/';
    onSignedIn();
  });
  return (
    <Card title={tr('Choose a new password', 'اختر كلمة مرور جديدة')} foot={<a href={href({ name: 'forgot' })}>{tr('Ask for a new link', 'اطلب رابطاً جديداً')}</a>}>
      <form className="stack" style={{ gap: 12 }} onSubmit={(e) => void submit(e)}>
        <Field label={tr('New password (at least 10 characters)', 'كلمة المرور الجديدة (10 أحرف على الأقل)')}>
          <input className="input" type="password" autoComplete="new-password" required minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} dir="ltr" />
        </Field>
        <Problem error={error} />
        <Submit busy={busy}>{tr('Save and sign in', 'حفظ وتسجيل الدخول')}</Submit>
      </form>
    </Card>
  );
}

/** An invitation link opened while signed out: a new address chooses a password and is in;
 *  an address with an account signs in, then accepts on the next screen. */
function Join({ onSignedIn }: { onSignedIn: () => void }) {
  const token = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('token') ?? '';
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  useEffect(() => {
    api.inviteInfo(token).then(setInfo, (e: Error) => setProblem(e.message));
  }, [token]);
  const { busy, error, submit } = useSubmit(async () => {
    if (info?.account) await api.signIn(info.email, password);
    else {
      await api.joinWithInvite(token, password);
      window.location.hash = '#/';
    }
    onSignedIn();
  });
  if (problem) {
    return (
      <Card title={tr('Invitation', 'دعوة')} foot={<a href={href({ name: 'signin' })}>{tr('Sign in', 'تسجيل الدخول')}</a>}>
        <div className="callout info">{problem}</div>
      </Card>
    );
  }
  if (!info) return null;
  return (
    <Card title={tr(`Join ${info.org} on Proov`, `انضم إلى ${info.org} في Proov`)}>
      <div className="muted" style={{ fontSize: 13 }}>
        {info.account
          ? tr(`${info.email} already has a Proov account: sign in, then accept.`, `للعنوان ${info.email} حساب في Proov: سجّل الدخول ثم اقبل الدعوة.`)
          : tr(`Choose a password for ${info.email} — opening this link confirmed the address.`, `اختر كلمة مرور للعنوان ${info.email} — فتح هذا الرابط أكّد العنوان.`)}
      </div>
      <form className="stack" style={{ gap: 12 }} onSubmit={(e) => void submit(e)}>
        <Field label={tr('Email', 'البريد الإلكتروني')}>
          <input className="input" type="email" value={info.email} readOnly dir="ltr" />
        </Field>
        <Field label={info.account ? tr('Password', 'كلمة المرور') : tr('Password (at least 10 characters)', 'كلمة المرور (10 أحرف على الأقل)')}>
          <input className="input" type="password" autoComplete={info.account ? 'current-password' : 'new-password'} required minLength={info.account ? 1 : 10} value={password} onChange={(e) => setPassword(e.target.value)} dir="ltr" />
        </Field>
        <Problem error={error} />
        <Submit busy={busy}>{info.account ? tr('Sign in', 'تسجيل الدخول') : tr(`Join ${info.org}`, `الانضمام إلى ${info.org}`)}</Submit>
      </form>
    </Card>
  );
}

/** The confirmation link: whoever reads the inbox chooses the password here, then is signed in. */
function Verify({ onSignedIn }: { onSignedIn: () => void }) {
  const token = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('token') ?? '';
  const [password, setPassword] = useState('');
  const { busy, error, submit } = useSubmit(async () => {
    await api.confirmEmail(token, password);
    window.location.hash = '#/';
    onSignedIn();
  });
  return (
    <Card title={tr('Choose your password', 'اختر كلمة المرور')} foot={<a href={href({ name: 'signup' })}>{tr('Ask for a new link', 'اطلب رابطاً جديداً')}</a>}>
      <div className="muted" style={{ fontSize: 13 }}>
        {tr('Your email is confirmed by this link. Choose the password you will sign in with.', 'هذا الرابط يؤكد بريدك. اختر كلمة المرور التي ستسجّل الدخول بها.')}
      </div>
      <form className="stack" style={{ gap: 12 }} onSubmit={(e) => void submit(e)}>
        <Field label={tr('Password (at least 10 characters)', 'كلمة المرور (10 أحرف على الأقل)')}>
          <input className="input" type="password" autoComplete="new-password" required minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} dir="ltr" />
        </Field>
        <Problem error={error} />
        <Submit busy={busy}>{tr('Save and sign in', 'حفظ وتسجيل الدخول')}</Submit>
      </form>
    </Card>
  );
}

/** The second step of signing in: the code from the authenticator app, or a recovery code. */
function TwoStepCode({ ticket, onSignedIn }: { ticket: string; onSignedIn: () => void }) {
  const [code, setCode] = useState('');
  const { busy, error, submit } = useSubmit(async () => {
    await api.twoStepVerify(ticket, code);
    onSignedIn();
  });
  return (
    <Card title={tr('Two-step sign-in', 'تسجيل الدخول بخطوتين')} foot={<a href={href({ name: 'signin' })} onClick={() => window.location.reload()}>{tr('Start again', 'البدء من جديد')}</a>}>
      <div className="muted" style={{ fontSize: 13 }}>
        {tr('Type the 6-digit code your authenticator app shows for Proov — or one of your recovery codes.', 'اكتب الرمز المكوّن من 6 أرقام الذي يعرضه تطبيق المصادقة لـ Proov — أو أحد رموز الاسترداد.')}
      </div>
      <form className="stack" style={{ gap: 12 }} onSubmit={(e) => void submit(e)}>
        <Field label={tr('Code', 'الرمز')}>
          <input className="input mono" autoComplete="one-time-code" inputMode="text" required autoFocus value={code} onChange={(e) => setCode(e.target.value)} dir="ltr" />
        </Field>
        <Problem error={error} />
        <Submit busy={busy}>{tr('Sign in', 'تسجيل الدخول')}</Submit>
      </form>
    </Card>
  );
}
