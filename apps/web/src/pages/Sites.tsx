import { Award, BadgeCheck, Globe, Lock, RefreshCcw, Send, ShieldCheck, ShieldQuestion, Workflow } from 'lucide-react';
import { useState } from 'react';
import { TopBar } from '../App.js';
import { api, PRESETS, type Project, type ScanListItem } from '../api.js';
import { ago, hostOf } from '../format.js';
import { tr } from '../i18n.js';
import { navigate } from '../router.js';
import { AccessDialog } from '../components/Access.js';
import { FlowsDialog } from '../components/Flows.js';
import { LoginsDialog } from '../components/Logins.js';
import { TrackerDialog } from '../components/Tracker.js';
import { VerifyDialog } from '../components/VerifyDialog.js';
import { Empty, Grade, Skeleton, useAsync, useCopy, useToast, VerdictBadge } from '../ui.js';

export function Sites() {
  const projects = useAsync<Project[]>(() => api.projects(), []);
  const scans = useAsync<ScanListItem[]>(() => api.scans(), []);
  const [verifying, setVerifying] = useState<Project | null>(null);
  const [loginsOf, setLoginsOf] = useState<Project | null>(null);
  const [accessOf, setAccessOf] = useState<Project | null>(null);
  const [trackerOf, setTrackerOf] = useState<Project | null>(null);
  const [flowsOf, setFlowsOf] = useState<Project | null>(null);
  const { copy, view } = useCopy();
  const toast = useToast();
  const latest = (p: Project) => (scans.data ?? []).find((s) => s.projectId === p.id && s.status === 'done');

  const rescan = async (p: Project) => {
    if (!p.origin) return;
    try {
      const { scanId } = await api.startScan({ target: p.origin + '/', ...PRESETS.standard, envType: 'production' });
      navigate({ name: 'scan', id: scanId, tab: 'overview' });
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  const list = (projects.data ?? []).filter((p) => /^https?:/.test(p.origin ?? ''));
  return (
    <>
      <TopBar crumbs={[{ label: tr('Sites', 'المواقع') }]} />
      <div className="content">
        <div className="page-head">
          <div>
            <h1>{tr('Sites', 'المواقع')}</h1>
            <div className="sub">{tr('Every website you have scanned. Verify you own a site to unlock click-through checks, full security details and testing behind a login.', 'كل المواقع التي فحصتها. وثّق ملكيتك لأي موقع لتفعيل اختبارات النقر، وتفاصيل الأمان الكاملة، والاختبار بعد تسجيل الدخول.')}</div>
          </div>
        </div>
        {projects.loading ? (
          <Skeleton h={180} />
        ) : list.length ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 12 }}>
            {list.map((p) => {
              const s = latest(p);
              return (
                <div key={p.id} className="panel">
                  <div className="panel-pad stack" style={{ gap: 12 }}>
                    <div className="row">
                      <div className="icon-tile">
                        <Globe size={16} />
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="ellipsis" style={{ fontWeight: 600 }}>
                          {hostOf(p.origin ?? p.name)}
                        </div>
                        <div className="faint" style={{ fontSize: 12 }}>
                          {s ? tr(`scanned ${ago(s.finishedAt)}`, `آخر فحص ${ago(s.finishedAt)}`) : tr('not scanned yet', 'لم يُفحص بعد')}
                        </div>
                      </div>
                      <Grade score={s?.score ?? null} large />
                    </div>
                    <div className="row wrap" style={{ gap: 6 }}>
                      {s?.verdict ? <VerdictBadge value={s.verdict} /> : null}
                      {p.verified ? (
                        <span className="badge v-ready">
                          <BadgeCheck size={12} /> {tr('verified owner', 'مالك موثّق')}
                        </span>
                      ) : (
                        <span className="badge">
                          <ShieldQuestion size={12} /> {tr('not verified', 'غير موثّق')}
                        </span>
                      )}
                      {s ? <span className="badge">{tr(`${s.bugs} open bugs`, `أخطاء مفتوحة: ${s.bugs}`)}</span> : null}
                      {p.access.bypassHeader || p.access.stagingPassword ? (
                        <span className="badge" title={tr("Proov sends this site's access settings with every request to it", 'يرسل Proov إعدادات الوصول الخاصة بهذا الموقع مع كل طلب إليه')}>
                          <ShieldCheck size={11} /> {[p.access.bypassHeader ? tr('bypass header', 'ترويسة التجاوز') : '', p.access.stagingPassword ? tr('staging password', 'كلمة مرور بيئة الاختبار') : ''].filter(Boolean).join(' + ')}
                        </span>
                      ) : null}
                      {p.tracker ? (
                        <span className="badge" title={tr('Findings can be sent to this issue tracker', 'يمكن إرسال النتائج إلى أداة تتبع المشكلات هذه')}>
                          <Send size={11} /> {p.tracker}
                        </span>
                      ) : null}
                      {p.logins.length ? (
                        <span className={`badge${p.logins.some((l) => l.lastOk === false) ? ' v-not-ready' : ''}`}>
                          <Lock size={11} /> {p.logins.map((l) => l.role).join(', ')}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="row wrap" style={{ borderTop: '1px solid var(--border)', padding: '10px 14px', gap: 6 }}>
                    {s ? (
                      <a className="btn sm" href={`#/scan/${s.id}`}>
                        {tr('Latest results', 'أحدث النتائج')}
                      </a>
                    ) : null}
                    <button className="btn sm" onClick={() => void rescan(p)}>
                      <RefreshCcw size={13} /> {tr('Scan again', 'أعد الفحص')}
                    </button>
                    <span className="sp" />
                    <button className="btn ghost sm" onClick={() => setAccessOf(p)} title={tr('Firewall bypass header, staging password', 'ترويسة تجاوز جدار الحماية، كلمة مرور بيئة الاختبار')}>
                      <ShieldCheck size={13} /> {tr('Access', 'الوصول')}
                    </button>
                    <button className="btn ghost sm" onClick={() => setFlowsOf(p)} title={tr('Journeys recorded by clicking, replayed in every scan', 'رحلات تُسجَّل بالنقر وتُعاد في كل فحص')}>
                      <Workflow size={13} /> {tr('Flows', 'المسارات')}
                    </button>
                    <button className="btn ghost sm" onClick={() => setLoginsOf(p)}>
                      <Lock size={13} /> {tr('Logins', 'حسابات الاختبار')}
                    </button>
                    <button className="btn ghost sm" onClick={() => setTrackerOf(p)} title={tr('GitHub Issues, GitLab, Jira or Linear', 'GitHub Issues أو GitLab أو Jira أو Linear')}>
                      <Send size={13} /> {tr('Issues', 'التذاكر')}
                    </button>
                    <button
                      className="btn ghost sm"
                      onClick={() => void copy(tr('Badge', 'الشارة'), `[![Proov](${window.location.origin}/api/projects/${p.id}/badge.svg)](${window.location.origin}/#/sites)`)}
                      title={tr('Copy a badge with the latest verdict (Markdown, for a README)', 'انسخ شارة بآخر حكم (Markdown لملف README)')}
                    >
                      <Award size={13} /> {tr('Badge', 'الشارة')}
                    </button>
                    {p.verified ? null : (
                      <button className="btn ghost sm" onClick={() => setVerifying(p)}>
                        {tr('Verify', 'توثيق')}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="panel">
            <Empty icon={<Globe size={18} />} title={tr('No sites yet', 'لا توجد مواقع بعد')}>
              <a href="#/new">{tr('Scan your first site →', 'افحص موقعك الأول ←')}</a>
            </Empty>
          </div>
        )}
      </div>
      {trackerOf ? (
        <TrackerDialog
          projectId={trackerOf.id}
          onClose={() => {
            setTrackerOf(null);
            projects.reload();
          }}
        />
      ) : null}
      {accessOf ? (
        <AccessDialog
          projectId={accessOf.id}
          origin={accessOf.origin ?? ''}
          onClose={() => {
            setAccessOf(null);
            projects.reload();
          }}
        />
      ) : null}
      {loginsOf ? (
        <LoginsDialog
          projectId={loginsOf.id}
          origin={loginsOf.origin ?? ''}
          onVerify={() => {
            setVerifying(loginsOf);
            setLoginsOf(null);
          }}
          onClose={() => {
            setLoginsOf(null);
            projects.reload();
          }}
        />
      ) : null}
      {view}
      {flowsOf ? <FlowsDialog project={flowsOf} onClose={() => setFlowsOf(null)} /> : null}
      {verifying ? (
        <VerifyDialog
          projectId={verifying.id}
          host={verifying.origin ?? verifying.name}
          onClose={() => {
            setVerifying(null);
            projects.reload();
          }}
        />
      ) : null}
    </>
  );
}
