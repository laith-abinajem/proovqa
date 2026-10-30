import { Bell, Pause, Play, Plus, Radar, Send, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { TopBar } from '../App.js';
import { api, type Monitor } from '../api.js';
import { MonitorDialog } from '../components/Dialogs.js';
import { dateTimeText, hostOf } from '../format.js';
import { tr } from '../i18n.js';
import { navigate } from '../router.js';
import { Empty, Skeleton, useAsync, useToast, VerdictBadge } from '../ui.js';

const every = (h: number) => (h % 168 === 0 ? (h === 168 ? tr('Weekly', 'أسبوعيًا') : tr(`Every ${h / 168} weeks`, `كل ${h / 168} أسبوع`)) : h % 24 === 0 ? (h === 24 ? tr('Daily', 'يوميًا') : tr(`Every ${h / 24} days`, `كل ${h / 24} يوم`)) : tr(`Every ${h} h`, `كل ${h} ساعة`));

export function Monitors() {
  const res = useAsync<Monitor[]>(() => api.monitors(), []);
  const [creating, setCreating] = useState(false);
  const toast = useToast();

  const act = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn();
      toast(msg);
      res.reload();
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  return (
    <>
      <TopBar
        crumbs={[{ label: tr('Monitors', 'المراقبة') }]}
        actions={
          <button className="btn sm" onClick={() => setCreating(true)}>
            <Plus size={14} /> {tr('New monitor', 'مراقبة جديدة')}
          </button>
        }
      />
      <div className="content">
        <div className="page-head">
          <div>
            <h1>{tr('Monitors', 'المراقبة')}</h1>
            <div className="sub">{tr('Scheduled re-scans. You get an email, a Slack or a Teams message only when something changes: a new bug, a bug that came back, or a different verdict.', 'إعادة فحص مجدولة. تصلك رسالة بريد إلكتروني أو رسالة على Slack أو Teams فقط عند حدوث تغيير: خطأ جديد، أو خطأ عاد للظهور، أو حكم مختلف.')}</div>
          </div>
        </div>
        {res.loading ? (
          <Skeleton h={160} />
        ) : res.data?.length ? (
          <div className="panel">
            <table className="table">
              <thead>
                <tr>
                  <th>{tr('Site', 'الموقع')}</th>
                  <th>{tr('Schedule', 'الجدول')}</th>
                  <th>{tr('Last result', 'آخر نتيجة')}</th>
                  <th>{tr('Alerts', 'التنبيهات')}</th>
                  <th>{tr('Next run', 'التشغيل التالي')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {res.data.map((m) => (
                  <tr key={m.id}>
                    <td style={{ fontWeight: 500 }}>{hostOf(m.target)}</td>
                    <td>{m.enabled ? every(m.intervalHours) : <span className="badge">{tr('Paused', 'متوقفة مؤقتًا')}</span>}</td>
                    <td>
                      {m.lastScan ? (
                        <a href={`#/scan/${m.lastScan.id}`}>
                          <VerdictBadge value={m.lastScan.status === 'done' ? (m.lastScan.verdict ?? 'ready-with-risks') : m.lastScan.status} />
                        </a>
                      ) : (
                        <span className="faint">—</span>
                      )}
                    </td>
                    <td className="muted" style={{ fontSize: 12.5 }}>
                      {[m.notifyEmail, m.slackWebhook ? 'Slack' : null, m.teamsWebhook ? 'Teams' : null].filter(Boolean).join(' + ') || tr('none', 'لا يوجد')}
                      <div className="faint">{m.onlyChanges ? tr('only on changes', 'عند التغيير فقط') : tr('every scan', 'مع كل فحص')}</div>
                    </td>
                    <td className="faint nowrap">{m.enabled ? dateTimeText(m.nextRunAt) : '—'}</td>
                    <td>
                      <div className="row" style={{ justifyContent: 'flex-end', gap: 4 }}>
                        <button
                          className="btn ghost sm"
                          title={tr('Run now', 'شغّل الآن')}
                          onClick={async () => {
                            const r = await api.runMonitor(m.id);
                            if (r.scanId) navigate({ name: 'scan', id: r.scanId, tab: 'overview' });
                          }}
                        >
                          <Play size={13} />
                        </button>
                        <button className="btn ghost sm" title={tr('Send a test alert', 'أرسل تنبيهًا تجريبيًا')} onClick={() => void act(() => api.testAlert(m.id), tr('Test alert sent', 'تم إرسال التنبيه التجريبي'))}>
                          <Send size={13} />
                        </button>
                        <button className="btn ghost sm" title={m.enabled ? tr('Pause', 'إيقاف مؤقت') : tr('Resume', 'استئناف')} onClick={() => void act(() => api.updateMonitor(m.id, { enabled: !m.enabled }), m.enabled ? tr('Paused', 'تم الإيقاف المؤقت') : tr('Resumed', 'تم الاستئناف'))}>
                          {m.enabled ? <Pause size={13} /> : <Bell size={13} />}
                        </button>
                        <button
                          className="btn ghost sm danger"
                          title={tr('Delete', 'حذف')}
                          onClick={() => {
                            if (confirm(tr(`Delete the monitor for ${hostOf(m.target)}? Past scans are kept.`, `حذف مراقبة ${hostOf(m.target)}؟ ستبقى الفحوصات السابقة محفوظة.`))) void act(() => api.deleteMonitor(m.id), tr('Monitor deleted', 'تم حذف المراقبة'));
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="panel">
            <Empty icon={<Radar size={18} />} title={tr('No monitors yet', 'لا توجد مراقبة بعد')}>
              {tr('Keep a site healthy after launch: Proov re-scans it and tells you when something breaks.', 'حافظ على سلامة موقعك بعد الإطلاق: يعيد Proov فحصه ويبلغك عند حدوث أي عطل.')}
              <div style={{ marginTop: 12 }}>
                <button className="btn primary sm" onClick={() => setCreating(true)}>
                  <Plus size={14} /> {tr('Create a monitor', 'أنشئ مراقبة')}
                </button>
              </div>
            </Empty>
          </div>
        )}
        {res.data?.length ? (
          <div className="faint" style={{ marginTop: 12, fontSize: 12.5 }}>
            {tr('During development, alert emails land in the local mail catcher:', 'أثناء التطوير، تصل رسائل التنبيه إلى صندوق البريد المحلي:')} <span dir="ltr">http://localhost:8025</span>
          </div>
        ) : null}
      </div>
      {creating ? (
        <MonitorDialog
          target=""
          onClose={() => {
            setCreating(false);
            res.reload();
          }}
        />
      ) : null}
    </>
  );
}
