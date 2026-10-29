import { Activity, ArrowRight, Bug, Globe, LayoutDashboard, Plus, Radar, Search, Settings, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, type ScanListItem } from '../api.js';
import { ago, hostOf, VERDICT_LABEL } from '../format.js';

interface Option {
  id: string;
  label: string;
  hint?: string;
  icon: ReactNode;
  go: () => void;
}

const nav = (hash: string) => () => (window.location.hash = hash);

/** Ctrl/⌘+K: jump to any screen, site or scan. */
export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const [scans, setScans] = useState<ScanListItem[]>([]);

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);
  useEffect(() => {
    if (!open) return;
    setQ('');
    setSel(0);
    api.scans().then(setScans, () => setScans([]));
  }, [open]);

  const options = useMemo<Option[]>(() => {
    const base: Option[] = [
      { id: 'new', label: 'New scan', hint: 'Paste a URL', icon: <Plus size={15} />, go: nav('#/new') },
      { id: 'home', label: 'Overview', icon: <LayoutDashboard size={15} />, go: nav('#/') },
      { id: 'scans', label: 'Scans', icon: <Activity size={15} />, go: nav('#/scans') },
      { id: 'issues', label: 'Issues', icon: <Bug size={15} />, go: nav('#/issues') },
      { id: 'sites', label: 'Sites', icon: <Globe size={15} />, go: nav('#/sites') },
      { id: 'monitors', label: 'Monitors', icon: <Radar size={15} />, go: nav('#/monitors') },
      { id: 'learning', label: 'Learning', icon: <Sparkles size={15} />, go: nav('#/learning') },
      { id: 'settings', label: 'Integrations', icon: <Settings size={15} />, go: nav('#/settings') },
    ];
    const recent = scans.slice(0, 30).map<Option>((s) => ({
      id: s.id,
      label: hostOf(s.target),
      hint: `${s.status === 'done' ? VERDICT_LABEL[s.verdict ?? ''] ?? '' : VERDICT_LABEL[s.status] ?? s.status} · ${ago(s.createdAt)}`,
      icon: <ArrowRight size={15} />,
      go: nav(`#/scan/${s.id}`),
    }));
    const all = [...base, ...recent];
    const t = q.trim().toLowerCase();
    return t ? all.filter((o) => `${o.label} ${o.hint ?? ''}`.toLowerCase().includes(t)).slice(0, 12) : all.slice(0, 12);
  }, [scans, q]);

  if (!open) return null;
  const run = (o: Option | undefined) => {
    if (!o) return;
    o.go();
    setOpen(false);
  };
  return (
    <>
      <div className="overlay" onClick={() => setOpen(false)} />
      <div className="palette" role="dialog" aria-label="Command palette">
        <div className="row" style={{ paddingInlineStart: 16 }}>
          <Search size={16} className="faint" />
          <input
            autoFocus
            value={q}
            placeholder="Jump to a page, site or scan…"
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') (e.preventDefault(), setSel((s) => Math.min(s + 1, options.length - 1)));
              else if (e.key === 'ArrowUp') (e.preventDefault(), setSel((s) => Math.max(s - 1, 0)));
              else if (e.key === 'Enter') run(options[sel]);
            }}
          />
        </div>
        <div style={{ maxHeight: 380, overflow: 'auto', padding: '6px 0' }}>
          {options.map((o, i) => (
            <div key={o.id} className={`opt${i === sel ? ' on' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => run(o)}>
              <span className="faint">{o.icon}</span>
              <span>{o.label}</span>
              {o.hint ? <span className="faint" style={{ fontSize: 12 }}>{o.hint}</span> : null}
            </div>
          ))}
          {!options.length ? <div className="empty" style={{ padding: 20 }}>No matches</div> : null}
        </div>
      </div>
    </>
  );
}
