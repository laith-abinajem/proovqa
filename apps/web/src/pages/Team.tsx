import { Users } from 'lucide-react';
import { useState } from 'react';
import { TopBar } from '../App.js';
import { api, type Me, type Role, type TeamView } from '../api.js';
import { dateTimeText } from '../format.js';
import { tr } from '../i18n.js';
import { Empty, Skeleton, useAsync, useToast } from '../ui.js';

const ROLE: Record<Role, () => string> = {
  owner: () => tr('Owner', 'مالك'),
  admin: () => tr('Admin', 'مسؤول'),
  member: () => tr('Member', 'عضو'),
  viewer: () => tr('Viewer', 'مشاهد'),
};
const ROLE_HINT = () =>
  tr(
    'Owners manage everything; admins manage everyone but owners; members scan and change findings; viewers only look.',
    'المالك يدير كل شيء؛ المسؤول يدير الجميع عدا المالكين؛ العضو يفحص ويغيّر حالة النتائج؛ المشاهد يطّلع فقط.',
  );

/** Roles `me` may give (the API checks the same: apps/api/src/routes/team.ts refusal). */
const assignable = (me: Role): Role[] => (me === 'owner' ? ['owner', 'admin', 'member', 'viewer'] : me === 'admin' ? ['admin', 'member', 'viewer'] : []);

export function Team({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const team = useAsync<TeamView>(() => api.team(), []);
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('member');
  const roles = assignable(me.role);
  const manages = (target: Role) => roles.length > 0 && (me.role === 'owner' || target !== 'owner');

  const run = async (work: () => Promise<unknown>, done?: string) => {
    try {
      await work();
      team.reload();
      if (done) toast(done);
    } catch (e) {
      toast((e as Error).message, true);
    }
  };
  const leave = () =>
    run(async () => {
      if (!window.confirm(tr(`Leave ${me.org.name}?`, `مغادرة ${me.org.name}؟`))) return;
      await api.leave();
      window.location.hash = '#/';
      onChanged();
    });

  return (
    <>
      <TopBar crumbs={[{ label: tr('Team', 'الفريق') }]} />
      <div className="content">
        <div className="page-head">
          <div>
            <h1>{tr('Team', 'الفريق')}</h1>
            <div className="sub">{ROLE_HINT()}</div>
          </div>
          <button className="btn sm" onClick={() => void leave()}>
            {tr('Leave this team', 'مغادرة هذا الفريق')}
          </button>
        </div>

        {roles.length ? (
          <form
            className="panel panel-pad row"
            style={{ gap: 8, marginBottom: 16 }}
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await api.invite(email.trim(), role);
                setEmail('');
              }, tr(`Invitation sent to ${email.trim()}`, `أُرسلت الدعوة إلى ${email.trim()}`));
            }}
          >
            <input className="input" style={{ flex: 1 }} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder={tr('Email address to invite', 'البريد الإلكتروني للدعوة')} dir="ltr" />
            <select className="select" value={role} onChange={(e) => setRole(e.target.value as Role)} aria-label={tr('Role', 'الدور')}>
              {roles.map((r) => (
                <option key={r} value={r}>
                  {ROLE[r]()}
                </option>
              ))}
            </select>
            <button className="btn sm primary" type="submit">
              {tr('Invite', 'دعوة')}
            </button>
          </form>
        ) : null}

        <div className="panel">
          {team.loading && !team.data ? (
            <div className="panel-pad">
              <Skeleton h={120} />
            </div>
          ) : team.data ? (
            <table className="table">
              <thead>
                <tr>
                  <th>{tr('Person', 'الشخص')}</th>
                  <th>{tr('Role', 'الدور')}</th>
                  <th>{tr('Since', 'منذ')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {team.data.members.map((m) => (
                  <tr key={m.userId}>
                    <td>
                      <span dir="ltr">{m.email}</span>
                      {m.userId === me.user.id ? <span className="faint"> · {tr('you', 'أنت')}</span> : null}
                    </td>
                    <td>
                      {m.userId !== me.user.id && manages(m.role) ? (
                        <select className="select" value={m.role} onChange={(e) => void run(() => api.setRole(m.userId, e.target.value as Role))} aria-label={tr(`Role of ${m.email}`, `دور ${m.email}`)}>
                          {[...new Set([m.role, ...roles])].map((r) => (
                            <option key={r} value={r}>
                              {ROLE[r]()}
                            </option>
                          ))}
                        </select>
                      ) : (
                        ROLE[m.role]()
                      )}
                    </td>
                    <td className="muted">{dateTimeText(m.joinedAt)}</td>
                    <td style={{ textAlign: 'end' }}>
                      {m.userId !== me.user.id && manages(m.role) ? (
                        <button className="btn sm" onClick={() => void run(() => api.removeMember(m.userId), tr(`Removed ${m.email}`, `أُزيل ${m.email}`))}>
                          {tr('Remove', 'إزالة')}
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
                {team.data.invites.map((i) => (
                  <tr key={i.id}>
                    <td>
                      <span dir="ltr">{i.email}</span>
                      <span className="faint"> · {tr('invited', 'مدعو')}</span>
                    </td>
                    <td>{ROLE[i.role]()}</td>
                    <td className="muted">{tr(`until ${dateTimeText(i.expiresAt)}`, `حتى ${dateTimeText(i.expiresAt)}`)}</td>
                    <td style={{ textAlign: 'end' }}>
                      {manages(i.role) ? (
                        <button className="btn sm" onClick={() => void run(() => api.cancelInvite(i.id), tr('Invitation cancelled', 'أُلغيت الدعوة'))}>
                          {tr('Cancel', 'إلغاء')}
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <Empty icon={<Users size={18} />} title={tr('The team could not be loaded', 'تعذّر تحميل الفريق')}>
              {team.error}
            </Empty>
          )}
        </div>
      </div>
    </>
  );
}

/** A signed-in person opening an invitation link: accept it and move into that team. */
export function JoinTeam({ onChanged }: { onChanged: () => void }) {
  const token = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('token') ?? '';
  const info = useAsync(() => api.inviteInfo(token), [token]);
  const toast = useToast();
  const accept = async () => {
    try {
      const r = await api.acceptInvite(token);
      toast(tr(`You joined ${r.org}`, `انضممت إلى ${r.org}`));
      window.location.hash = '#/';
      onChanged();
    } catch (e) {
      toast((e as Error).message, true);
    }
  };
  return (
    <>
      <TopBar crumbs={[{ label: tr('Invitation', 'دعوة') }]} />
      <div className="content">
        <div className="panel panel-pad stack" style={{ gap: 12, maxWidth: 520 }}>
          {info.loading ? (
            <Skeleton h={60} />
          ) : info.data ? (
            <>
              <div>
                {tr(`You are invited to ${info.data.org} as ${ROLE[info.data.role]()}, for ${info.data.email}.`, `أنت مدعو إلى ${info.data.org} بدور ${ROLE[info.data.role]()}، للعنوان ${info.data.email}.`)}
              </div>
              <button className="btn primary" style={{ alignSelf: 'flex-start' }} onClick={() => void accept()}>
                {tr(`Join ${info.data.org}`, `الانضمام إلى ${info.data.org}`)}
              </button>
            </>
          ) : (
            <div className="callout info">{info.error}</div>
          )}
        </div>
      </div>
    </>
  );
}
