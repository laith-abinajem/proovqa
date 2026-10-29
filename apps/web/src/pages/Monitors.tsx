import { Bell, Pause, Play, Plus, Radar, Send, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { TopBar } from '../App.js';
import { api, type Monitor } from '../api.js';
import { MonitorDialog } from '../components/Dialogs.js';
import { hostOf } from '../format.js';
import { navigate } from '../router.js';
import { Empty, Skeleton, useAsync, useToast, VerdictBadge } from '../ui.js';

const every = (h: number) => (h % 168 === 0 ? (h === 168 ? 'Weekly' : `Every ${h / 168} weeks`) : h % 24 === 0 ? (h === 24 ? 'Daily' : `Every ${h / 24} days`) : `Every ${h} h`);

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
        crumbs={[{ label: 'Monitors' }]}
        actions={
          <button className="btn sm" onClick={() => setCreating(true)}>
            <Plus size={14} /> New monitor
          </button>
        }
      />
      <div className="content">
        <div className="page-head">
          <div>
            <h1>Monitors</h1>
            <div className="sub">Scheduled re-scans. You get an email or a Slack message only when something changes: a new bug, a bug that came back, or a different verdict.</div>
          </div>
        </div>
        {res.loading ? (
          <Skeleton h={160} />
        ) : res.data?.length ? (
          <div className="panel">
            <table className="table">
              <thead>
                <tr>
                  <th>Site</th>
                  <th>Schedule</th>
                  <th>Last result</th>
                  <th>Alerts</th>
                  <th>Next run</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {res.data.map((m) => (
                  <tr key={m.id}>
                    <td style={{ fontWeight: 500 }}>{hostOf(m.target)}</td>
                    <td>{m.enabled ? every(m.intervalHours) : <span className="badge">Paused</span>}</td>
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
                      {[m.notifyEmail, m.slackWebhook ? 'Slack' : null].filter(Boolean).join(' + ') || 'none'}
                      <div className="faint">{m.onlyChanges ? 'only on changes' : 'every scan'}</div>
                    </td>
                    <td className="faint nowrap">{m.enabled ? new Date(m.nextRunAt).toLocaleString() : '—'}</td>
                    <td>
                      <div className="row" style={{ justifyContent: 'flex-end', gap: 4 }}>
                        <button
                          className="btn ghost sm"
                          title="Run now"
                          onClick={async () => {
                            const r = await api.runMonitor(m.id);
                            if (r.scanId) navigate({ name: 'scan', id: r.scanId, tab: 'overview' });
                          }}
                        >
                          <Play size={13} />
                        </button>
                        <button className="btn ghost sm" title="Send a test alert" onClick={() => void act(() => api.testAlert(m.id), 'Test alert sent')}>
                          <Send size={13} />
                        </button>
                        <button className="btn ghost sm" title={m.enabled ? 'Pause' : 'Resume'} onClick={() => void act(() => api.updateMonitor(m.id, { enabled: !m.enabled }), m.enabled ? 'Paused' : 'Resumed')}>
                          {m.enabled ? <Pause size={13} /> : <Bell size={13} />}
                        </button>
                        <button
                          className="btn ghost sm danger"
                          title="Delete"
                          onClick={() => {
                            if (confirm(`Delete the monitor for ${hostOf(m.target)}? Past scans are kept.`)) void act(() => api.deleteMonitor(m.id), 'Monitor deleted');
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
            <Empty icon={<Radar size={18} />} title="No monitors yet">
              Keep a site healthy after launch: Proov re-scans it and tells you when something breaks.
              <div style={{ marginTop: 12 }}>
                <button className="btn primary sm" onClick={() => setCreating(true)}>
                  <Plus size={14} /> Create a monitor
                </button>
              </div>
            </Empty>
          </div>
        )}
        {res.data?.length ? (
          <div className="faint" style={{ marginTop: 12, fontSize: 12.5 }}>
            During development, alert emails land in the local mail catcher: http://localhost:8025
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
