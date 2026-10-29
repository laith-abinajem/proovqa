import { Activity, Search } from 'lucide-react';
import { useState } from 'react';
import { TopBar } from '../App.js';
import { api, type ScanListItem } from '../api.js';
import { ScanTable } from '../components/ScanTable.js';
import { Empty, Skeleton, useAsync, usePoll } from '../ui.js';

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'live', label: 'Running' },
  { key: 'not-ready', label: 'Not ready' },
  { key: 'ready-with-risks', label: 'With risks' },
  { key: 'ready', label: 'Ready' },
  { key: 'failed', label: 'Failed' },
] as const;

export function Scans() {
  const scans = useAsync<ScanListItem[]>(() => api.scans(), []);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['key']>('all');
  const [q, setQ] = useState('');
  const list = scans.data ?? [];
  usePoll(scans.reload, 2500, list.some((s) => s.status === 'running' || s.status === 'queued'));

  const shown = list.filter((s) => {
    if (q && !s.target.toLowerCase().includes(q.toLowerCase())) return false;
    if (filter === 'all') return true;
    if (filter === 'live') return s.status === 'running' || s.status === 'queued';
    if (filter === 'failed') return s.status === 'failed';
    return s.status === 'done' && s.verdict === filter;
  });

  return (
    <>
      <TopBar crumbs={[{ label: 'Scans' }]} />
      <div className="content">
        <div className="page-head">
          <div>
            <h1>Scans</h1>
            <div className="sub">Every scan, newest first. Click one to see its verdict, issues and pages.</div>
          </div>
        </div>
        <div className="row wrap" style={{ marginBottom: 14 }}>
          {FILTERS.map((f) => (
            <button key={f.key} className={`chip${filter === f.key ? ' on' : ''}`} onClick={() => setFilter(f.key)}>
              {f.label}
            </button>
          ))}
          <span className="sp" />
          <label className="row input" style={{ padding: '5px 10px', gap: 6 }}>
            <Search size={14} className="faint" />
            <input style={{ background: 'transparent', border: 0, outline: 0, width: 200 }} placeholder="Filter by site" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
        </div>
        <div className="panel">
          {scans.loading ? (
            <div className="panel-pad">
              <Skeleton h={120} />
            </div>
          ) : shown.length ? (
            <ScanTable scans={shown} />
          ) : (
            <Empty icon={<Activity size={18} />} title={list.length ? 'Nothing matches this filter' : 'No scans yet'}>
              {list.length ? null : <a href="#/new">Start your first scan →</a>}
            </Empty>
          )}
        </div>
      </div>
    </>
  );
}
