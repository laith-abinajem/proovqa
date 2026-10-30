import { Monitor } from 'lucide-react';
import { TopBar } from '../App.js';
import { api, type Me, type SessionView } from '../api.js';
import { dateTimeText } from '../format.js';
import { tr } from '../i18n.js';
import { Empty, Skeleton, useAsync, useToast } from '../ui.js';

/** The signed-in person's own account: where they are signed in, and signing out elsewhere. */
export function YourAccount({ me }: { me: Me }) {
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
        <div className="sub" style={{ marginBottom: 12 }}>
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
