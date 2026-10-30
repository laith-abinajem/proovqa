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

const NAV: { route: Route; label: () => string; icon: ReactNode; group?: () => string }[] = [
  { route: { name: 'home' }, label: () => tr('Overview', 'نظرة عامة'), icon: <LayoutDashboard size={16} /> },
  { route: { name: 'new' }, label: () => tr('New scan', 'فحص جديد'), icon: <Plus size={16} /> },
  { route: { name: 'scans' }, label: () => tr('Scans', 'الفحوصات'), icon: <Activity size={16} />, group: () => tr('Results', 'النتائج') },
  { route: { name: 'issues' }, label: () => tr('Issues', 'المشكلات'), icon: <Bug size={16} /> },
  { route: { name: 'sites' }, label: () => tr('Sites', 'المواقع'), icon: <Globe size={16} /> },
  { route: { name: 'monitors' }, label: () => tr('Monitors', 'المراقبة'), icon: <Radar size={16} />, group: () => tr('Automation', 'الأتمتة') },
  { route: { name: 'learning' }, label: () => tr('Learning', 'التعلّم'), icon: <Sparkles size={16} /> },
  { route: { name: 'settings' }, label: () => tr('Integrations', 'التكاملات'), icon: <Settings size={16} />, group: () => tr('Workspace', 'مساحة العمل') },
  { route: { name: 'team' }, label: () => tr('Team', 'الفريق'), icon: <Users size={16} /> },
  { route: { name: 'plan' }, label: () => tr('Plan & usage', 'الخطة والاستخدام'), icon: <Gauge size={16} /> },
];

const section = (r: Route): string => (r.name === 'scan' ? 'scans' : r.name);

/** English ⇄ العربية, remembered per browser. */
function LangSwitch() {
  const { lang, setLang } = useLang();
  return (
    <button type="button" className="nav-item" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')} title={tr('Show the dashboard in Arabic', 'اعرض لوحة التحكم بالإنجليزية')} lang={lang === 'ar' ? 'en' : 'ar'}>
      <Languages size={16} />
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

/** "Free plan · 3 / 10 scans this month" — the plan's limits are checked before each scan. */
function UsageLine() {
  const u = useAsync<Usage>(() => api.usage(), []);
  usePoll(u.reload, 30_000, true);
  if (!u.data) return null;
  const { plan, scans, aiUsd } = u.data;
  const full = plan.scansPerMonth !== null && scans >= plan.scansPerMonth;
  return (
    <a className="faint" href="#/plan" style={{ display: 'block', padding: '0 10px 6px', fontSize: 12, textDecoration: 'none' }} title={tr('Plan & usage', 'الخطة والاستخدام')}>
      {tr(`${plan.name} plan`, `خطة ${plan.nameAr}`)} ·{' '}
      <span style={full ? { color: 'var(--verdict-not-ready)' } : undefined}>
        {plan.scansPerMonth === null ? tr(`${scans} scans this month`, `${scans} فحص هذا الشهر`) : tr(`${scans} / ${plan.scansPerMonth} scans this month`, `${scans} / ${plan.scansPerMonth} فحص هذا الشهر`)}
      </span>
      {plan.aiUsdPerMonth ? <span dir="ltr"> · AI ${aiUsd.toFixed(2)} / ${plan.aiUsdPerMonth.toFixed(2)}</span> : null}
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
        {NAV.map((n) => (
          <div key={n.route.name} style={{ display: 'contents' }}>
            {n.group ? <div className="eyebrow group">{n.group()}</div> : null}
            <a className={`nav-item${section(route) === n.route.name ? ' on' : ''}`} href={href(n.route)}>
              {n.icon}
              {n.label()}
            </a>
          </div>
        ))}
        <div className="side-foot">
          <a className="faint" href="#/account" style={{ display: 'block', padding: '6px 10px', fontSize: 12, wordBreak: 'break-all', textDecoration: 'none' }} dir="ltr" title={tr('Your account', 'حسابك')}>
            {me.user.email}
          </a>
          <OrgSwitch me={me} />
          <UsageLine />
          <button className="nav-item" onClick={() => void api.signOut().finally(onSignedOut)} style={{ border: 0, background: 'transparent', width: '100%', cursor: 'pointer', textAlign: 'start' }}>
            <LogOut size={16} />
            {tr('Sign out', 'تسجيل الخروج')}
          </button>
          <LangSwitch />
          <a className="nav-item" href="/bot" target="_blank" rel="noreferrer">
            <BookOpen size={16} />
            ProovBot
          </a>
          <HealthLine health={health.data} />
        </div>
      </nav>
      <div className="main">
        <Page route={route} me={me} onChanged={onChanged} />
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
        <span className="muted">{storageOk ? tr('All systems normal', 'كل الأنظمة تعمل بشكل طبيعي') : tr('Storage is down', 'التخزين متوقف')}</span>
      </div>
      <div className="row">
        <span className={`dot ${health.ai ? 'pass' : 'not-tested'}`} />
        <span className="muted">{health.ai ? tr('AI agent on', 'وكيل الذكاء الاصطناعي يعمل') : tr('AI agent off (no key)', 'وكيل الذكاء الاصطناعي متوقف (لا يوجد مفتاح)')}</span>
      </div>
      {health.trust ? (
        <div className="row">
          <span className="dot" style={{ background: 'var(--highlight)' }} />
          <span className="muted">{tr('Local dev trust on', 'وضع الثقة للتطوير المحلي مفعّل')}</span>
        </div>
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
      return <Learning />;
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
        title={tr('Search (Ctrl/⌘+K)', 'بحث (Ctrl/⌘+K)')}
      >
        {tr('Search', 'بحث')} <span className="kbd">⌘K</span>
      </button>
      {actions}
      <a className="btn primary sm" href="#/new">
        <Plus size={14} />
        {tr('New scan', 'فحص جديد')}
      </a>
    </header>
  );
}
