import { Monitor, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { TopBar } from '../App.js';
import { api, type Me, type SessionView } from '../api.js';
import { dateTimeText } from '../format.js';
import { tr } from '../i18n.js';
import { Empty, Skeleton, useAsync, useCopy, useToast } from '../ui.js';

/** The signed-in person's own account: where they are signed in, and signing out elsewhere. */
export function YourAccount({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const sessions = useAsync<SessionView[]>(() => api.sessions(), []);
  const toast = useToast();
  const run = async (work: () => Promise<unknown>, done: string) => {
    try {
      await work();
      sessions.reload();
      toast(done);
    } catch (e) {
      toast((e as Error).message, true);
    }
  };
  const others = (sessions.data ?? []).filter((x) => !x.current).length;
  return (
    <>
      <TopBar crumbs={[{ label: tr('Your account', 'حسابك') }]} />
      <div className="content">
        <div className="page-head">
          <div>
            <h1>{tr('Your account', 'حسابك')}</h1>
            <div className="sub" dir="ltr" style={{ textAlign: 'start' }}>
              {me.user.email}
            </div>
          </div>
          {others ? (
            <button className="btn sm" onClick={() => void run(() => api.endOtherSessions(), tr('Signed out everywhere else', 'تم تسجيل الخروج من كل مكان آخر'))}>
              {tr('Sign out everywhere else', 'تسجيل الخروج من كل مكان آخر')}
            </button>
          ) : null}
        </div>
        <TwoStep me={me} onChanged={onChanged} />
        <div className="sub" style={{ margin: '20px 0 12px' }}>
          {tr(
            'Where your account is signed in. Proov emails you when it is signed in from a browser it has not seen on your account before; a new password signs out everywhere.',
            'الأماكن التي سُجّل فيها دخول حسابك. يرسل Proov إليك بريدًا عند تسجيل الدخول من متصفح لم يره على حسابك من قبل؛ وكلمة المرور الجديدة تُخرجك من كل مكان.',
          )}
        </div>
        <div className="panel">
          {sessions.loading && !sessions.data ? (
            <div className="panel-pad">
              <Skeleton h={100} />
            </div>
          ) : sessions.data?.length ? (
            <table className="table">
              <thead>
                <tr>
                  <th>{tr('Browser', 'المتصفح')}</th>
                  <th>{tr('Address', 'العنوان')}</th>
                  <th>{tr('Last active', 'آخر نشاط')}</th>
                  <th>{tr('Signed in', 'تسجيل الدخول')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {sessions.data.map((x) => (
                  <tr key={x.id}>
                    <td>
                      <span dir="ltr">{x.device}</span>
                      {x.current ? <span className="faint"> · {tr('this browser', 'هذا المتصفح')}</span> : null}
                      <div className="faint" style={{ fontSize: 12 }}>{x.org}</div>
                    </td>
                    <td className="mono muted" dir="ltr">
                      {x.ip ?? '—'}
                    </td>
                    <td className="muted">{dateTimeText(x.lastSeenAt)}</td>
                    <td className="muted">{dateTimeText(x.createdAt)}</td>
                    <td style={{ textAlign: 'end' }}>
                      {x.current ? null : (
                        <button className="btn sm" onClick={() => void run(() => api.endSession(x.id), tr('Signed out', 'تم تسجيل الخروج'))}>
                          {tr('Sign out', 'تسجيل الخروج')}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty icon={<Monitor size={18} />} title={tr('No sessions could be listed', 'تعذّر عرض الجلسات')}>
              {sessions.error}
            </Empty>
          )}
        </div>
      </div>
    </>
  );
}

/** Two-step sign-in with an authenticator app: set up, confirmed with a code, recovery codes
 *  shown once; turned off with a code. */
function TwoStep({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const toast = useToast();
  const { copy, view } = useCopy();
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };
  const input = (
    <input className="input mono" style={{ width: 160 }} autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" dir="ltr" />
  );
  return (
    <div className="panel panel-pad stack" style={{ gap: 12 }}>
      <div className="row" style={{ gap: 10 }}>
        <ShieldCheck size={16} />
        <b>{tr('Two-step sign-in', 'تسجيل الدخول بخطوتين')}</b>
        <span className="badge">{me.user.twoStep ? tr('On', 'مفعّل') : tr('Off', 'غير مفعّل')}</span>
      </div>
      {codes ? (
        <>
          <div>{tr('Save these recovery codes somewhere safe. Each one signs you in once if you lose your phone — they are shown only now.', 'احفظ رموز الاسترداد هذه في مكان آمن. كل رمز يُدخلك مرة واحدة إن فقدت هاتفك — ولن تُعرض مرة أخرى.')}</div>
          <div className="mono" dir="ltr" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: 6 }}>
            {codes.map((c) => (
              <span key={c}>{c}</span>
            ))}
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn sm" onClick={() => void copy(tr('Recovery codes', 'رموز الاسترداد'), codes.join('\n'))}>
              {tr('Copy them', 'انسخها')}
            </button>
            <button className="btn sm primary" onClick={() => setCodes(null)}>
              {tr('I saved them', 'حفظتها')}
            </button>
          </div>
        </>
      ) : me.user.twoStep ? (
        <>
          <div className="muted">{tr('Signing in asks for a code from your authenticator app after your password. To turn it off, type a current code or a recovery code.', 'يطلب تسجيل الدخول رمزًا من تطبيق المصادقة بعد كلمة المرور. لإيقافه، اكتب رمزًا حاليًا أو رمز استرداد.')}</div>
          <div className="row" style={{ gap: 8 }}>
            {input}
            <button
              className="btn sm"
              disabled={busy || !code.trim()}
              onClick={() =>
                void act(async () => {
                  await api.twoStepDisable(code);
                  setCode('');
                  toast(tr('Two-step sign-in is off', 'أُوقف تسجيل الدخول بخطوتين'));
                  onChanged();
                })
              }
            >
              {tr('Turn off', 'إيقاف')}
            </button>
          </div>
        </>
      ) : setup ? (
        <>
          <div>
            {tr('1. In your authenticator app (Google Authenticator, Microsoft Authenticator, 1Password …) add an account with this setup key:', '1. في تطبيق المصادقة (Google Authenticator أو Microsoft Authenticator أو 1Password …) أضف حسابًا بمفتاح الإعداد هذا:')}
          </div>
          <div className="row" style={{ gap: 8 }}>
            <span className="mono" dir="ltr" style={{ fontSize: 15, letterSpacing: 1 }}>
              {setup.secret.replace(/(.{4})/g, '$1 ').trim()}
            </span>
            <button className="btn sm" onClick={() => void copy(tr('Setup key', 'مفتاح الإعداد'), setup.secret)}>
              {tr('Copy', 'نسخ')}
            </button>
            <a className="btn sm" href={setup.uri}>
              {tr('Open in the app (on a phone)', 'افتحه في التطبيق (على الهاتف)')}
            </a>
          </div>
          <div>{tr('2. Type the 6-digit code it shows:', '2. اكتب الرمز المكوّن من 6 أرقام الذي يعرضه:')}</div>
          <div className="row" style={{ gap: 8 }}>
            {input}
            <button
              className="btn sm primary"
              disabled={busy || !code.trim()}
              onClick={() =>
                void act(async () => {
                  const r = await api.twoStepEnable(code);
                  setCode('');
                  setSetup(null);
                  setCodes(r.recoveryCodes);
                  onChanged();
                })
              }
            >
              {tr('Turn on', 'تفعيل')}
            </button>
          </div>
        </>
      ) : (
        <div className="row" style={{ gap: 12 }}>
          <span className="muted" style={{ flex: 1 }}>
            {tr('After your password, signing in also asks for a code from an app on your phone — so a stolen password alone is not enough.', 'بعد كلمة المرور، يطلب تسجيل الدخول أيضًا رمزًا من تطبيق على هاتفك — فلا تكفي كلمة مرور مسروقة وحدها.')}
          </span>
          <button className="btn sm primary" disabled={busy} onClick={() => void act(async () => setSetup(await api.twoStepSetup()))}>
            {tr('Set up', 'إعداد')}
          </button>
        </div>
      )}
      {view}
    </div>
  );
}
