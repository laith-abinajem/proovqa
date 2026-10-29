import { Activity, ArrowRight, BadgeCheck, Ban, CheckCircle2, Eye, Gauge, Globe2, Plug, Radar, ScanSearch, ShieldCheck, Smartphone } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { TopBar } from '../App.js';
import { api, type Monitor, type Project, type ScanListItem } from '../api.js';
import { ScanBox } from '../components/ScanBox.js';
import { LiveRow, ScanTable } from '../components/ScanTable.js';
import { ago, hostOf } from '../format.js';
import { Empty, Grade, Skeleton, Stat, useAsync, usePoll, VerdictBadge } from '../ui.js';

export function Home() {
  const scans = useAsync<ScanListItem[]>(() => api.scans(), []);
  const list = scans.data ?? [];
  const live = list.filter((s) => s.status === 'running' || s.status === 'queued');
  usePoll(scans.reload, 2500, live.length > 0);

  const sites = useMemo(() => {
    const bySite = new Map<string, ScanListItem>();
    for (const s of list) {
      if (s.status !== 'done') continue;
      const h = hostOf(s.target);
      if (!bySite.has(h)) bySite.set(h, s);
    }
    return [...bySite.entries()];
  }, [list]);

  const done = list.filter((s) => s.status === 'done');
  const weekAgo = Date.now() - 7 * 86400_000;
  const thisWeek = list.filter((s) => new Date(s.createdAt).getTime() > weekAgo).length;
  const latestPerSite = sites.map(([, s]) => s);
  const openBugs = latestPerSite.reduce((n, s) => n + s.bugs, 0);
  const scored = latestPerSite.filter((s) => s.score !== null && s.score !== undefined);
  const avg = scored.length ? Math.round(scored.reduce((n, s) => n + (s.score ?? 0), 0) / scored.length) : null;
  const notReady = latestPerSite.filter((s) => s.verdict === 'not-ready').length;

  return (
    <>
      <TopBar crumbs={[{ label: 'Overview' }]} />
      <div className="content">
        <div className="page-head">
          <div>
            <div className="eyebrow lead">QA command center</div>
            <h1>Test a website like a senior QA engineer</h1>
            <div className="sub">Every page discovered and tested in a real browser — only proven bugs, with screenshots, fix prompts and a go-live verdict.</div>
          </div>
        </div>

        <ScanBox autoFocus />

        {live.length ? (
          <>
            <h2 className="sec">
              <span className="dot live" /> Running now
            </h2>
            <div className="panel list">
              {live.map((s) => (
                <LiveRow key={s.id} scan={s} />
              ))}
            </div>
          </>
        ) : null}

        {scans.loading ? (
          <div className="panel panel-pad" style={{ marginTop: 28 }}>
            <Skeleton h={80} />
          </div>
        ) : !list.length ? (
          <FirstRun />
        ) : (
          <>
            <h2 className="sec">At a glance</h2>
            <div className="panel">
              <div className="grid-cells cols-4">
                <Stat label="Sites tested" value={sites.length} hint={`${done.length} finished scans`} />
                <Stat label="Open bugs" value={openBugs} hint="latest scan of each site" />
                <Stat
                  label="Average score"
                  value={
                    <span className="row" style={{ gap: 10 }}>
                      <span>
                        {avg ?? '—'}
                        {avg !== null ? <small>/100</small> : null}
                      </span>
                      {avg !== null ? <Grade score={avg} /> : null}
                    </span>
                  }
                  hint={notReady ? `${notReady} site(s) not ready to go live` : 'no site blocked from going live'}
                />
                <Stat label="Scans this week" value={thisWeek} hint={live.length ? `${live.length} running now` : 'all finished'} />
              </div>
            </div>

            <Ideas list={list} />

            <div className="two-col" style={{ marginTop: 16 }}>
              <div className="panel">
                <div className="panel-head">
                  <span className="title">Recent scans</span>
                  <span className="sp" />
                  <a className="btn ghost sm" href="#/scans">
                    All scans <ArrowRight size={13} />
                  </a>
                </div>
                <ScanTable scans={list.slice(0, 8)} compact />
              </div>
              <div className="panel">
                <div className="panel-head">
                  <span className="title">Sites</span>
                  <span className="sp" />
                  <a className="btn ghost sm" href="#/sites">
                    Manage <ArrowRight size={13} />
                  </a>
                </div>
                <div className="list">
                  {sites.slice(0, 8).map(([host, s]) => (
                    <a key={host} className="item click" href={`#/scan/${s.id}`}>
                      <Grade score={s.score ?? null} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="ellipsis" style={{ fontWeight: 500 }}>
                          {host}
                        </div>
                        <div className="faint" style={{ fontSize: 12 }}>
                          {s.bugs} open bugs · {ago(s.finishedAt)}
                        </div>
                      </div>
                      {s.verdict ? <VerdictBadge value={s.verdict} /> : null}
                    </a>
                  ))}
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </>
  );
}

/** "Ideas for you": the next useful step, from simple rules over what exists. */
function Ideas({ list }: { list: ScanListItem[] }) {
  const projects = useAsync<Project[]>(() => api.projects(), []);
  const monitors = useAsync<Monitor[]>(() => api.monitors(), []);
  if (!projects.data || !monitors.data) return null;
  const latest = list.find((s) => s.status === 'done');
  const unverified = projects.data.filter((p) => /^https?:/.test(p.origin ?? '') && !p.verified);
  // Judge each site by its latest finished scan only (older scans may be fixed already).
  const latestPerSite = new Map<string, ScanListItem>();
  for (const s of list) if (s.status === 'done' && !latestPerSite.has(hostOf(s.target))) latestPerSite.set(hostOf(s.target), s);
  const blocked = [...latestPerSite.values()].filter((s) => s.verdict === 'not-ready');
  const ideas: { icon: ReactNode; title: string; text: string; href: string }[] = [];
  if (blocked[0]) ideas.push({ icon: <Ban size={16} />, title: `Fix the blockers on ${hostOf(blocked[0].target)}`, text: 'It is not ready to go live yet — the summary lists what blocks it.', href: `#/scan/${blocked[0].id}` });
  if (unverified[0]) ideas.push({ icon: <BadgeCheck size={16} />, title: `Verify ${hostOf(unverified[0].origin ?? unverified[0].name)}`, text: 'Unlocks clicking through every button and full security details. Takes two minutes.', href: '#/sites' });
  if (!monitors.data.length && latest) ideas.push({ icon: <Radar size={16} />, title: `Monitor ${hostOf(latest.target)}`, text: 'Re-scan on a schedule and get an alert only when something breaks.', href: '#/monitors' });
  ideas.push({ icon: <Plug size={16} />, title: 'Connect your coding agent', text: 'Claude Code or Cursor can scan your site and fetch fix prompts over MCP.', href: '#/settings' });
  return (
    <>
      <h2 className="sec">Ideas for you</h2>
      <div className="panel">
        <div className={`grid-cells cols-${Math.min(4, ideas.length)}`}>
          {ideas.slice(0, 4).map((i) => (
            <a key={i.title} className="stat" href={i.href} style={{ display: 'block' }}>
              <div className="icon-tile">{i.icon}</div>
              <div style={{ fontWeight: 600, marginTop: 12 }}>{i.title}</div>
              <div className="faint" style={{ fontSize: 12.5, marginTop: 4 }}>
                {i.text}
              </div>
            </a>
          ))}
        </div>
      </div>
    </>
  );
}

const CHECKS = [
  { icon: <ScanSearch size={16} />, title: 'Every page', text: 'robots.txt, sitemaps and links → every page gets a status' },
  { icon: <Smartphone size={16} />, title: '11 screen sizes', text: 'from a 320px phone to 1920px desktop, landscape too' },
  { icon: <Eye size={16} />, title: 'Accessibility', text: 'WCAG 2.2 AA, plus contrast checks for Arabic text' },
  { icon: <Gauge size={16} />, title: 'Speed', text: 'Core Web Vitals measured in a real browser' },
  { icon: <ShieldCheck size={16} />, title: 'Security (passive)', text: 'TLS, headers, cookies, mixed content, hacked-site signs' },
  { icon: <Globe2 size={16} />, title: 'Arabic & English', text: 'RTL layout, mixed-direction text, bilingual reports' },
  { icon: <Activity size={16} />, title: 'Live checks', text: 'console errors, broken files, dead buttons (verified sites)' },
  { icon: <CheckCircle2 size={16} />, title: 'Go-live verdict', text: 'computed from a published checklist — never a guess' },
];

function FirstRun() {
  return (
    <>
      <h2 className="sec">What every scan checks</h2>
      <div className="panel">
        <div className="grid-cells cols-4">
          {CHECKS.map((c) => (
            <div key={c.title} className="stat">
              <div className="icon-tile">{c.icon}</div>
              <div style={{ fontWeight: 600, marginTop: 12 }}>{c.title}</div>
              <div className="faint" style={{ fontSize: 12.5, marginTop: 4 }}>
                {c.text}
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="panel" style={{ marginTop: 16 }}>
        <Empty icon={<ScanSearch size={18} />} title="No scans yet">
          Paste your site's address above — a Standard scan takes about 3 minutes.
        </Empty>
      </div>
    </>
  );
}
