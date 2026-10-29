import { Activity, BookOpen, Bug, FolderKanban, Globe, LayoutDashboard, Plus, Radar, Settings, Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import { api, type Health } from './api.js';
import { CommandPalette } from './components/CommandPalette.js';
import { href, useRoute, type Route } from './router.js';
import { Home } from './pages/Home.js';
import { Issues } from './pages/Issues.js';
import { Learning } from './pages/Learning.js';
import { Monitors } from './pages/Monitors.js';
import { NewScan } from './pages/NewScan.js';
import { ScanView } from './pages/ScanView.js';
import { Scans } from './pages/Scans.js';
import { SettingsPage } from './pages/Settings.js';
import { Sites } from './pages/Sites.js';
import { useAsync, usePoll } from './ui.js';

const NAV: { route: Route; label: string; icon: ReactNode; group?: string }[] = [
  { route: { name: 'home' }, label: 'Overview', icon: <LayoutDashboard size={16} /> },
  { route: { name: 'new' }, label: 'New scan', icon: <Plus size={16} /> },
  { route: { name: 'scans' }, label: 'Scans', icon: <Activity size={16} />, group: 'Results' },
  { route: { name: 'issues' }, label: 'Issues', icon: <Bug size={16} /> },
  { route: { name: 'sites' }, label: 'Sites', icon: <Globe size={16} /> },
  { route: { name: 'monitors' }, label: 'Monitors', icon: <Radar size={16} />, group: 'Automation' },
  { route: { name: 'learning' }, label: 'Learning', icon: <Sparkles size={16} /> },
  { route: { name: 'settings' }, label: 'Integrations', icon: <Settings size={16} />, group: 'Workspace' },
];

const section = (r: Route): string => (r.name === 'scan' ? 'scans' : r.name);

export function App() {
  const route = useRoute();
  const health = useAsync<Health>(() => api.health(), []);
  usePoll(health.reload, 30_000, true);

  return (
    <div className="shell">
      <nav className="side" aria-label="Main">
        <a className="brand" href="#/">
          <span className="logo">P</span>
          <span>Proov</span>
        </a>
        {NAV.map((n) => (
          <div key={n.label} style={{ display: 'contents' }}>
            {n.group ? <div className="eyebrow group">{n.group}</div> : null}
            <a className={`nav-item${section(route) === n.route.name ? ' on' : ''}`} href={href(n.route)}>
              {n.icon}
              {n.label}
            </a>
          </div>
        ))}
        <div className="side-foot">
          <a className="nav-item" href="/bot" target="_blank" rel="noreferrer">
            <BookOpen size={16} />
            ProovBot
          </a>
          <HealthLine health={health.data} />
        </div>
      </nav>
      <div className="main">
        <Page route={route} />
      </div>
      <CommandPalette />
    </div>
  );
}

function HealthLine({ health }: { health: Health | null }) {
  if (!health) return null;
  const storageOk = health.storage === 'ok';
  return (
    <div className="stack" style={{ gap: 6, padding: '6px 10px', fontSize: 12 }}>
      <div className="row">
        <span className={`dot ${storageOk ? 'pass' : 'issues'}`} />
        <span className="muted">{storageOk ? 'All systems normal' : 'Storage is down'}</span>
      </div>
      <div className="row">
        <span className={`dot ${health.ai ? 'pass' : 'not-tested'}`} />
        <span className="muted">{health.ai ? 'AI agent on' : 'AI agent off (no key)'}</span>
      </div>
      {health.trust ? (
        <div className="row">
          <span className="dot" style={{ background: 'var(--highlight)' }} />
          <span className="muted">Local dev trust on</span>
        </div>
      ) : null}
    </div>
  );
}

function Page({ route }: { route: Route }) {
  switch (route.name) {
    case 'home':
      return <Home />;
    case 'new':
      return <NewScan />;
    case 'scans':
      return <Scans />;
    case 'scan':
      return <ScanView id={route.id} tab={route.tab} />;
    case 'issues':
      return <Issues />;
    case 'sites':
      return <Sites />;
    case 'monitors':
      return <Monitors />;
    case 'learning':
      return <Learning />;
    case 'settings':
      return <SettingsPage />;
    default:
      return (
        <>
          <TopBar crumbs={[{ label: 'Not found' }]} />
          <div className="content">
            <div className="panel">
              <div className="empty">
                <div className="icon-tile">
                  <FolderKanban size={18} />
                </div>
                <div style={{ color: 'var(--text)', fontWeight: 600 }}>This page does not exist</div>
                <a className="btn sm" style={{ marginTop: 12 }} href="#/">
                  Back to overview
                </a>
              </div>
            </div>
          </div>
        </>
      );
  }
}

export function TopBar({ crumbs, actions }: { crumbs: { label: string; href?: string }[]; actions?: ReactNode }) {
  return (
    <header className="topbar">
      <div className="crumbs">
        {crumbs.map((c, i) => (
          <span key={i} className="row" style={{ gap: 8, minWidth: 0 }}>
            {i > 0 ? <span className="faint">/</span> : null}
            {c.href ? (
              <a href={c.href} className="ellipsis">
                {c.label}
              </a>
            ) : (
              <span className="cur ellipsis">{c.label}</span>
            )}
          </span>
        ))}
      </div>
      <span className="sp" />
      <button
        className="btn ghost sm"
        onClick={() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))}
        title="Search (Ctrl/⌘+K)"
      >
        Search <span className="kbd">⌘K</span>
      </button>
      {actions}
      <a className="btn primary sm" href="#/new">
        <Plus size={14} />
        New scan
      </a>
    </header>
  );
}
