import { Activity, ArrowRight, ArrowUp, BadgeCheck, Ban, CheckCircle2, Eye, Gauge, Globe2, Plug, Radar, ScanSearch, ShieldCheck, Smartphone } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { TopBar } from '../App.js';
import { api, type Monitor, type Project, type ScanListItem } from '../api.js';
import { PlanNotice } from './Plan.js';
import { LiveRow, ScanTable } from '../components/ScanTable.js';
import { ago, hostOf, plural } from '../format.js';
import { tr } from '../i18n.js';
import { Empty, Grade, Skeleton, Stat, useAsync, usePoll, VerdictBadge } from '../ui.js';
import { pendingScanTarget } from '../website-handoff.js';

export function Home() {
  // The address a visitor brought from Proov's website shows in the bar; New scan opens with it filled in.
  const pending = pendingScanTarget();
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
      <TopBar crumbs={[{ label: tr('Overview', 'نظرة عامة') }]} />
      <div className="content">
        <div className="page-head">
          <div>
            <div className="eyebrow lead">{tr('QA command center', 'مركز اختبار الجودة')}</div>
            <h1>{tr('Test a website like a senior QA engineer', 'اختبر موقعك كما يختبره مهندس جودة خبير')}</h1>
            <div className="sub">{tr('Every page discovered and tested in a real browser — only proven bugs, with screenshots, fix prompts and a go-live verdict.', 'نكتشف كل صفحة ونختبرها في متصفح حقيقي — أخطاء مثبتة فقط، مع لقطات شاشة وأوامر إصلاح جاهزة وحكم على جاهزية الإطلاق.')}</div>
          </div>
        </div>

        <PlanNotice />
        <a className="launcher" href="#/new">
          <Globe2 size={17} className="faint" />
          {pending ? (
            <span className="launcher-text pending" dir="ltr">
              {pending}
            </span>
          ) : (
            <span className="launcher-text">{tr('Paste a website to test…', 'الصق عنوان موقع لاختباره…')}</span>
          )}
          <span className="send-btn" aria-hidden="true">
            <ArrowUp size={16} />
          </span>
        </a>

        {live.length ? (
          <>
            <h2 className="sec">
              <span className="dot live" /> {tr('Running now', 'قيد التشغيل الآن')}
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
            <h2 className="sec">{tr('At a glance', 'نظرة سريعة')}</h2>
            <div className="panel">
              <div className="grid-cells cols-4">
                <Stat label={tr('Sites tested', 'المواقع المختبرة')} value={sites.length} hint={tr(`${done.length} finished scans`, `فحوصات مكتملة: ${done.length}`)} />
                <Stat label={tr('Open bugs', 'الأخطاء المفتوحة')} value={openBugs} hint={tr('latest scan of each site', 'من آخر فحص لكل موقع')} />
                <Stat
                  label={tr('Average score', 'متوسط الدرجة')}
                  value={
                    <span className="row" style={{ gap: 10 }}>
                      <span>
                        {avg ?? '—'}
                        {avg !== null ? <small>/100</small> : null}
                      </span>
                      {avg !== null ? <Grade score={avg} /> : null}
                    </span>
                  }
                  hint={notReady ? tr(`${plural(notReady, 'site')} not ready to go live`, `مواقع غير جاهزة للإطلاق: ${notReady}`) : tr('no site blocked from going live', 'لا شيء يمنع أي موقع من الإطلاق')}
                />
                <Stat label={tr('Scans this week', 'فحوصات هذا الأسبوع')} value={thisWeek} hint={live.length ? tr(`${live.length} running now`, `قيد التشغيل الآن: ${live.length}`) : tr('all finished', 'اكتملت جميعها')} />
              </div>
            </div>

            <Ideas list={list} />

            <div className="two-col" style={{ marginTop: 16 }}>
              <div className="panel">
                <div className="panel-head">
                  <span className="title">{tr('Recent scans', 'أحدث الفحوصات')}</span>
                  <span className="sp" />
                  <a className="btn ghost sm" href="#/scans">
                    {tr('All scans', 'كل الفحوصات')} <ArrowRight size={13} className="flip-rtl" />
                  </a>
                </div>
                <ScanTable scans={list.slice(0, 8)} compact />
              </div>
              <div className="panel">
                <div className="panel-head">
                  <span className="title">{tr('Sites', 'المواقع')}</span>
                  <span className="sp" />
                  <a className="btn ghost sm" href="#/sites">
                    {tr('Manage', 'إدارة')} <ArrowRight size={13} className="flip-rtl" />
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
                          {tr(`${s.bugs} open bugs`, `أخطاء مفتوحة: ${s.bugs}`)} · {ago(s.finishedAt)}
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
  if (blocked[0]) ideas.push({ icon: <Ban size={16} />, title: tr(`Fix the blockers on ${hostOf(blocked[0].target)}`, `أصلح العوائق في ${hostOf(blocked[0].target)}`), text: tr('It is not ready to go live yet — the summary lists what blocks it.', 'الموقع غير جاهز للإطلاق بعد — الملخص يوضح ما يعيقه.'), href: `#/scan/${blocked[0].id}` });
  if (unverified[0]) ideas.push({ icon: <BadgeCheck size={16} />, title: tr(`Verify ${hostOf(unverified[0].origin ?? unverified[0].name)}`, `وثّق ملكية ${hostOf(unverified[0].origin ?? unverified[0].name)}`), text: tr('Unlocks clicking through every button and full security details. Takes two minutes.', 'يتيح اختبار النقر على كل زر وعرض تفاصيل الأمان كاملة. يستغرق دقيقتين.'), href: '#/sites' });
  if (!monitors.data.length && latest) ideas.push({ icon: <Radar size={16} />, title: tr(`Monitor ${hostOf(latest.target)}`, `راقب ${hostOf(latest.target)}`), text: tr('Re-scan on a schedule and get an alert only when something breaks.', 'أعد الفحص وفق جدول زمني، وتلقَّ تنبيهًا فقط عند حدوث عطل.'), href: '#/monitors' });
  ideas.push({ icon: <Plug size={16} />, title: tr('Connect your coding agent', 'اربط وكيل البرمجة لديك'), text: tr('Claude Code or Cursor can scan your site and fetch fix prompts over MCP.', 'يمكن لـ Claude Code أو Cursor فحص موقعك وجلب أوامر الإصلاح عبر MCP.'), href: '#/settings' });
  return (
    <>
      <h2 className="sec">{tr('Ideas for you', 'اقتراحات لك')}</h2>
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

const checks = () => [
  { icon: <ScanSearch size={16} />, title: tr('Every page', 'كل الصفحات'), text: tr('robots.txt, sitemaps and links → every page gets a status', 'robots.txt وخرائط الموقع والروابط ← لكل صفحة حالة') },
  { icon: <Smartphone size={16} />, title: tr('11 screen sizes', '11 مقاسًا للشاشة'), text: tr('from a 320px phone to 1920px desktop, landscape too', 'من هاتف بعرض 320px إلى شاشة مكتبية بعرض 1920px، والوضع الأفقي أيضًا') },
  { icon: <Eye size={16} />, title: tr('Accessibility', 'سهولة الوصول'), text: tr('WCAG 2.2 AA, plus contrast checks for Arabic text', 'WCAG 2.2 AA، مع فحص تباين النص العربي') },
  { icon: <Gauge size={16} />, title: tr('Speed', 'السرعة'), text: tr('Core Web Vitals measured in a real browser', 'قياس Core Web Vitals في متصفح حقيقي') },
  { icon: <ShieldCheck size={16} />, title: tr('Security (passive)', 'الأمان (فحص غير تدخلي)'), text: tr('TLS, headers, cookies, mixed content, hacked-site signs', 'TLS والترويسات وملفات تعريف الارتباط والمحتوى المختلط وعلامات الاختراق') },
  { icon: <Globe2 size={16} />, title: tr('Arabic & English', 'العربية والإنجليزية'), text: tr('RTL layout, mixed-direction text, bilingual reports', 'تخطيط من اليمين إلى اليسار، ونصوص مختلطة الاتجاه، وتقارير بلغتين') },
  { icon: <Activity size={16} />, title: tr('Live checks', 'فحوصات حية'), text: tr('console errors, broken files, dead buttons (verified sites)', 'أخطاء وحدة التحكم، والملفات المعطلة، والأزرار التي لا تعمل (للمواقع الموثّقة)') },
  { icon: <CheckCircle2 size={16} />, title: tr('Go-live verdict', 'حكم جاهزية الإطلاق'), text: tr('computed from a published checklist — never a guess', 'محسوب من قائمة تحقق منشورة — دون أي تخمين') },
];

function FirstRun() {
  return (
    <>
      <h2 className="sec">{tr('What every scan checks', 'ما يشمله كل فحص')}</h2>
      <div className="panel">
        <div className="grid-cells cols-4">
          {checks().map((c) => (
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
        <Empty icon={<ScanSearch size={18} />} title={tr('No scans yet', 'لا توجد فحوصات بعد')}>
          {tr("Paste your site's address above — a Standard scan takes about 3 minutes.", 'الصق عنوان موقعك في الأعلى — يستغرق الفحص القياسي نحو 3 دقائق.')}
        </Empty>
      </div>
    </>
  );
}
