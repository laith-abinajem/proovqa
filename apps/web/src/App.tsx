import { Activity, BookOpen, Bug, FolderKanban, Globe, Languages, Gauge, LayoutDashboard, LogOut, Plus, Radar, Settings, Sparkles, Users } from 'lucide-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api, SIGNED_OUT, type Health, type Me, type Usage } from './api.js';
import { CommandPalette } from './components/CommandPalette.js';
import { href, useRoute, type Route } from './router.js';
import { AccountPage } from './pages/Account.js';
import { Home } from './pages/Home.js';
import { Issues } from './pages/Issues.js';
import { Learning } from './pages/Learning.js';
import { Monitors } from './pages/Monitors.js';
import { NewScan } from './pages/NewScan.js';
import { ScanView } from './pages/ScanView.js';
import { Scans } from './pages/Scans.js';
import { SettingsPage } from './pages/Settings.js';
import { Sites } from './pages/Sites.js';
import { PlanPage } from './pages/Plan.js';
import { YourAccount } from './pages/YourAccount.js';
import { JoinTeam, Team } from './pages/Team.js';
import { tr, useLang } from './i18n.js';
import { useAsync, usePoll } from './ui.js';

const NAV: { route: Route; label: () => string; icon: ReactNode; group?: () => string; founderOnly?: true }[] = [
  { route: { name: 'home' }, label: () => tr('Overview', 'نظرة عامة'), icon: <LayoutDashboard size={16} /> },
  { route: { name: 'new' }, label: () => tr('New scan', 'فحص جديد'), icon: <Plus size={16} /> },
  { route: { name: 'scans' }, label: () => tr('Scans', 'الفحوصات'), icon: <Activity size={16} />, group: () => tr('Results', 'النتائج') },
  { route: { name: 'issues' }, label: () => tr('Issues', 'المشكلات'), icon: <Bug size={16} /> },
  { route: { name: 'sites' }, label: () => tr('Sites', 'المواقع'), icon: <Globe size={16} /> },
  { route: { name: 'monitors' }, label: () => tr('Monitors', 'المراقبة'), icon: <Radar size={16} />, group: () => tr('Automation', 'الأتمتة') },
  { route: { name: 'learning' }, label: () => tr('Learning', 'التعلّم'), icon: <Sparkles size={16} />, founderOnly: true },
  { route: { name: 'settings' }, label: () => tr('Integrations', 'التكاملات'), icon: <Settings size={16} />, group: () => tr('Workspace', 'مساحة العمل') },
  { route: { name: 'team' }, label: () => tr('Team', 'الفريق'), icon: <Users size={16} /> },
  { route: { name: 'plan' }, label: () => tr('Plan & usage', 'الخطة والاستخدام'), icon: <Gauge size={16} /> },
];

const section = (r: Route): string => (r.name === 'scan' ? 'scans' : r.name);

/** English ⇄ العربية, remembered per browser. */
function LangSwitch() {
  const { lang, setLang } = useLang();
  return (
    <button type="button" className="foot-btn" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')} title={tr('Show the dashboard in Arabic', 'اعرض لوحة التحكم بالإنجليزية')} lang={lang === 'ar' ? 'en' : 'ar'}>
      <Languages size={14} />
      {lang === 'ar' ? 'English' : 'العربية'}
    </button>
  );
}

/** Who is signed in decides what shows: the account screens, or the dashboard. */
export function App() {
  const route = useRoute();
  // undefined while asking; null when nobody is signed in (or the session ended).
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const check = useCallback(() => void api.me().then(setMe, () => setMe(null)), []);
  useEffect(() => {
    check();
    const out = () => setMe(null);
    window.addEventListener(SIGNED_OUT, out);
    return () => window.removeEventListener(SIGNED_OUT, out);
  }, [check]);
  if (me === undefined) return null;
  if (!me) return <AccountPage route={route} onSignedIn={check} />;
  return <Shell route={route} me={me} onChanged={check} onSignedOut={() => setMe(null)} />;
}

/** Who is signed in, the plan and this month's scans — the plan's limits are checked before each scan. */
function AccountCard({ me }: { me: Me }) {
  const u = useAsync<Usage>(() => api.usage(), []);
  usePoll(u.reload, 30_000, true);
  const usage = u.data;
  const cap = usage?.plan.scansPerMonth ?? null;
  const share = usage && cap ? Math.min(1, usage.scans / cap) : 0;
  const full = !!usage && cap !== null && usage.scans >= cap;
  return (
    <a className="account-card" href="#/account" title={tr('Your account', 'حسابك')}>
      <span className="avatar" aria-hidden="true">
        {me.user.email.slice(0, 1).toUpperCase()}
      </span>
      <span style={{ minWidth: 0, flex: 1 }}>
        <span className="ellipsis" style={{ display: 'block', fontSize: 12.5, color: 'var(--text)' }} dir="ltr">
          {me.user.email}
        </span>
        {usage ? (
          <span className="faint" style={{ display: 'block', fontSize: 11.5 }}>
            {tr(`${usage.plan.name} plan`, `خطة ${usage.plan.nameAr}`)} ·{' '}
            <span className="num" style={full ? { color: 'var(--verdict-not-ready)' } : undefined}>
              {cap === null ? tr(`${usage.scans} scans`, `${usage.scans} فحص`) : `${usage.scans} / ${cap}`}
            </span>
            {cap !== null ? tr(' scans', ' فحص') : ''}
          </span>
        ) : null}
        {cap !== null ? (
          <span className="usage-bar" aria-hidden="true">
            <i style={{ width: `${Math.max(share * 100, share ? 3 : 0)}%`, background: full ? 'var(--verdict-not-ready)' : undefined }} />
          </span>
        ) : null}
      </span>
    </a>
  );
}

/** The organization being worked in; a choice when the person belongs to more than one. */
function OrgSwitch({ me }: { me: Me }) {
  if (me.orgs.length < 2) return null;
  const pick = async (orgId: string) => {
    await api.switchOrg(orgId);
    // Every screen reads its organization's data afresh.
    window.location.hash = '#/';
    window.location.reload();
  };
  return (
    <div style={{ padding: '0 10px 6px' }}>
      <select className="select" style={{ width: '100%' }} value={me.org.id} onChange={(e) => void pick(e.target.value)} aria-label={tr('Organization', 'المؤسسة')}>
        {me.orgs.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </div>
  );
}

function Shell({ route, me, onChanged, onSignedOut }: { route: Route; me: Me; onChanged: () => void; onSignedOut: () => void }) {
  const health = useAsync<Health>(() => api.health(), []);
  usePoll(health.reload, 30_000, true);

  return (
    <div className="shell">
      <nav className="side" aria-label={tr('Main', 'القائمة الرئيسية')}>
        <a className="brand" href="#/">
          <span className="logo">P</span>
          <span>Proov</span>
        </a>
        {NAV.filter((n) => !n.founderOnly || me.founder).map((n) => (
          <div key={n.route.name} style={{ display: 'contents' }}>
            {n.group ? <div className="eyebrow group">{n.group()}</div> : null}
            <a className={`nav-item${section(route) === n.route.name ? ' on' : ''}`} href={href(n.route)}>
              {n.icon}
              {n.label()}
            </a>
          </div>
        ))}
        <div className="side-foot">
          <HealthLine health={health.data} />
          <OrgSwitch me={me} />
          <AccountCard me={me} />
          <div className="foot-row">
            <LangSwitch />
            <a className="foot-btn" href="/bot" target="_blank" rel="noreferrer" title={tr('What ProovBot does — for site owners and IT', 'ما يفعله ProovBot — لأصحاب المواقع وفرق تقنية المعلومات')}>
              <BookOpen size={14} />
              ProovBot
            </a>
            <span className="sp" />
            <button type="button" className="foot-btn icon" onClick={() => void api.signOut().finally(onSignedOut)} title={tr('Sign out', 'تسجيل الخروج')} aria-label={tr('Sign out', 'تسجيل الخروج')}>
              <LogOut size={14} />
            </button>
          </div>
        </div>
      </nav>
      <div className="main">
        <Page route={route} me={me} onChanged={onChanged} />
      </div>
      <CommandPalette founder={me.founder} />
    </div>
  );
}

/** One quiet status line; the AI agent and dev trust only show as small tags when they matter. */
function HealthLine({ health }: { health: Health | null }) {
  if (!health) return null;
  const storageOk = health.storage === 'ok';
  return (
    <div className="health-line">
      <span className={`dot ${storageOk ? 'pass' : 'issues'}`} />
      <span className="muted ellipsis">{storageOk ? tr('Systems normal', 'الأنظمة تعمل') : tr('Storage is down', 'التخزين متوقف')}</span>
      <span className="sp" />
      {!health.ai ? (
        <span className="mini-tag" title={tr('AI agent off — no Claude key on this server', 'وكيل الذكاء الاصطناعي متوقف — لا يوجد مفتاح Claude على هذا الخادم')}>
          {tr('AI off', 'AI متوقف')}
        </span>
      ) : null}
      {health.trust ? (
        <span className="mini-tag hl" title={tr('Local dev trust on: every site is treated as verified (development only)', 'وضع الثقة للتطوير المحلي مفعّل: كل موقع يُعامَل كموقع موثَّق (للتطوير فقط)')}>
          dev
        </span>
      ) : null}
    </div>
  );
}

function Page({ route, me, onChanged }: { route: Route; me: Me; onChanged: () => void }) {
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
      return me.founder ? <Learning /> : <NotFound />;
    case 'settings':
      return <SettingsPage />;
    case 'team':
      return <Team me={me} onChanged={onChanged} />;
    case 'plan':
      return <PlanPage me={me} />;
    case 'account':
      return <YourAccount me={me} onChanged={onChanged} />;
    case 'join':
      return <JoinTeam onChanged={onChanged} />;
    case 'reset':
    case 'verify':
      // A link from an email works whoever is signed in on this browser.
      return <AccountPage route={route} onSignedIn={onChanged} />;
    case 'signin':
    case 'signup':
    case 'forgot':
      return <Home />;
    default:
      return <NotFound />;
  }
}

function NotFound() {
  return (
    <>
      <TopBar crumbs={[{ label: tr('Not found', 'غير موجودة') }]} />
      <div className="content">
        <div className="panel">
          <div className="empty">
            <div className="icon-tile">
              <FolderKanban size={18} />
            </div>
            <div style={{ color: 'var(--text)', fontWeight: 600 }}>{tr('This page does not exist', 'هذه الصفحة غير موجودة')}</div>
            <a className="btn sm" style={{ marginTop: 12 }} href="#/">
              {tr('Back to overview', 'العودة إلى النظرة العامة')}
            </a>
          </div>
        </div>
      </div>
    </>
  );
}

export function TopBar({ crumbs, actions, newScan = true }: { crumbs: { label: string; href?: string }[]; actions?: ReactNode; newScan?: boolean }) {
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
        title={tr('Search (Ctrl/⌘+K)', 'بحث (Ctrl/⌘+K)')}
      >
        {tr('Search', 'بحث')} <span className="kbd">⌘K</span>
      </button>
      {actions}
      {newScan ? (
        <a className="btn primary sm" href="#/new">
          <Plus size={14} />
          {tr('New scan', 'فحص جديد')}
        </a>
      ) : null}
    </header>
  );
}
