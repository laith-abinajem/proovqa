import { AlertTriangle, ArrowRight, Bell, Braces, Bug, Users, CheckCircle2, CircleDashed, ClipboardCopy, Download, FileText, Layers, ListChecks, Lock, Route, RefreshCcw, Search, Share2, SquarePen, XCircle } from 'lucide-react';
import { ApiTab } from '../components/ApiTab.js';
import { LoadTab } from '../components/LoadTab.js';
import { SiteMap } from '../components/SiteMap.js';
import { formCounts, FormsTab } from '../components/FormsTab.js';
import { APP_KINDS } from '@proov/core';
import { overallScore } from '@proov/core/score';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { TopBar } from '../App.js';
import { api, pageChange, PRESETS, type ApiCoverage, type ChangeCheck, type ChangeTest, type ConcurrencyReport, type PhoneCoverage, type Finding, type FormsCoverage, type Journeys, type LoginCoverage, type PageResult, type ScanDetail, type ScanRequest, type Severity, type Tracker, type Verdict, type AppBrief } from '../api.js';
import { MissedDialog, MonitorDialog, ShareDialog } from '../components/Dialogs.js';
import { FindingDetail, HistorySquares, type VerdictUpdate } from '../components/FindingDetail.js';
import { IssueDrawer } from '../components/IssueDrawer.js';
import { TodoCards } from '../components/Todos.js';
import { Menu } from '../components/Menu.js';
import { PageDrawer } from '../components/PageDrawer.js';
import { AREA_LABEL, CATEGORY_LABEL, dateTimeText, duration, findingTitle, hostOf, plural, SEVERITY_LABEL, shortUrl, siteKindText, verdictHeadline } from '../format.js';
import { href, navigate } from '../router.js';
import { AppMap, type AppState } from '../components/AppMap.js';
import { Places, type PlacesCoverage } from '../components/Places.js';
import { TestPlan } from '../components/TestPlan.js';
import { ScanQuestions } from '../components/ScanQuestions.js';
import { useShotViewer, type Shot } from '../components/ShotViewer.js';
import { Bar, CategoryTag, Empty, Grade, scoreColor, ScoreRing, SeverityBar, severityCounts, SeverityTag, Skeleton, Stat, useAsync, useCopy, usePoll, useToast, VerdictBadge } from '../ui.js';
import { currentLang, tr } from '../i18n.js';
import { pictureIsLive, quietness, stepIndex, stepName } from '../scan-progress.js';

const TABS = [
  { key: 'overview', label: () => tr('Summary', 'الملخص'), icon: <Layers size={14} /> },
  { key: 'findings', label: () => tr('Findings', 'النتائج'), icon: <Bug size={14} /> },
  { key: 'pages', label: () => tr('Pages', 'الصفحات'), icon: <FileText size={14} /> },
  { key: 'forms', label: () => tr('Forms', 'النماذج'), icon: <SquarePen size={14} /> },
  { key: 'api', label: () => 'API', icon: <Braces size={14} /> },
  { key: 'load', label: () => tr('Many users', 'عدة مستخدمين'), icon: <Users size={14} /> },
  { key: 'checklist', label: () => tr('Go-live checklist', 'قائمة الإطلاق'), icon: <ListChecks size={14} /> },
  { key: 'coverage', label: () => tr('Coverage', 'التغطية'), icon: <Search size={14} /> },
];

export function ScanView({ id, tab }: { id: string; tab: string }) {
  const res = useAsync<ScanDetail>(() => api.scan(id), [id]);
  const s = res.data?.scan;
  const live = s?.status === 'queued' || s?.status === 'running';
  usePoll(res.reload, 1500, !!live);

  const crumbs = [{ label: tr('Scans', 'الفحوصات'), href: '#/scans' }, { label: s ? shortUrl(s.target) : '…' }];
  if (res.error && !res.data) {
    return (
      <>
        <TopBar crumbs={crumbs} />
        <div className="content">
          <div className="panel">
            <Empty icon={<AlertTriangle size={18} />} title={tr('Could not load this scan', 'تعذّر تحميل هذا الفحص')}>
              {res.error}
            </Empty>
          </div>
        </div>
      </>
    );
  }
  if (!res.data || !s) {
    return (
      <>
        <TopBar crumbs={crumbs} />
        <div className="content stack" style={{ gap: 14 }}>
          <Skeleton h={28} w={360} />
          <Skeleton h={140} />
          <Skeleton h={260} />
        </div>
      </>
    );
  }
  return (
    <>
      <TopBar crumbs={crumbs} />
      <div className="content">{live ? <LiveRun detail={res.data} /> : s.status === 'failed' ? <Failed detail={res.data} /> : <Result detail={res.data} tab={tab} />}</div>
    </>
  );
}

// ------------------------------------------------------------------------------------- live
const STEPS = [
  { key: 'gatekeeper', label: () => tr('Safety check', 'فحص الأمان'), hint: () => tr('safe and reachable', 'آمن ويمكن الوصول إليه') },
  { key: 'crawl', label: () => tr('Find pages', 'اكتشاف الصفحات'), hint: () => tr('robots, sitemaps, links', 'robots وخرائط الموقع والروابط') },
  { key: 'site', label: () => tr('Site checks', 'فحوصات الموقع'), hint: () => tr('TLS, headers, links', 'TLS والترويسات والروابط') },
  { key: 'pages', label: () => tr('Test pages', 'اختبار الصفحات'), hint: () => tr('real browser, 11 screens', 'متصفح حقيقي، 11 شاشة') },
  { key: 'steps', label: () => tr('More checks', 'فحوصات إضافية'), hint: () => tr('browsers, forms, journeys', 'المتصفحات والنماذج والرحلات') },
  { key: 'verify', label: () => tr('Verify', 'التحقق'), hint: () => tr('group, reproduce, verdict', 'تجميع وإعادة إنتاج وإصدار الحكم') },
  { key: 'store', label: () => tr('Save report', 'حفظ التقرير'), hint: () => tr('screenshots + results', 'لقطات الشاشة + النتائج') },
];
const DEPTH: Record<string, () => string> = { full: () => tr('full test', 'اختبار كامل'), light: () => tr('light check', 'فحص خفيف'), html: () => tr('HTML check', 'فحص HTML') };

/** The same scan again: address, size, environment and the logged-in choice. */
function sameScanAgain(s: ScanDetail['scan']): ScanRequest {
  const o = (s.options ?? {}) as Record<string, unknown>;
  return {
    target: s.target,
    maxPages: Number(o['maxPages'] ?? PRESETS.standard.maxPages),
    ...(o['onlyPage'] === true ? { onlyPage: true } : {}),
    maxFullPages: Number(o['maxFullPages'] ?? PRESETS.standard.maxFullPages),
    lightBrowser: o['lightBrowser'] !== false,
    envType: o['envType'] === 'test' ? 'test' : 'production',
    ...(o['logins'] === false ? { logins: false } : {}),
    ...(o['submitForms'] === true ? { submitForms: true } : {}),
    ...(o['writeTogether'] === true ? { writeTogether: true } : {}),
    ...(o['rateLimits'] === true ? { rateLimits: true } : {}),
    ...(typeof (o['concurrency'] as { sessions?: unknown } | undefined)?.sessions === 'number' ? { concurrency: { sessions: (o['concurrency'] as { sessions: number }).sessions } } : {}),
    ...(Array.isArray(o['engines']) ? { engines: (o['engines'] as unknown[]).filter((e): e is 'webkit' | 'firefox' => e === 'webkit' || e === 'firefox') } : {}),
  };
}

function LiveRun({ detail }: { detail: ScanDetail }) {
  const s = detail.scan;
  const p = s.progress ?? {};
  const cur = stepIndex(p.stage);
  const pages = p.pages ?? [];
  const groups = new Map<string, NonNullable<typeof p.pages>>();
  for (const pg of pages) groups.set(pg.kind, [...(groups.get(pg.kind) ?? []), pg]);
  const done = pages.filter((x) => x.state === 'done' || x.state === 'error').length;
  // The list starts once the first check does: before that, none of it is news.
  const checks = p.steps?.some((c) => c.state !== 'todo') ? p.steps : [];
  const checksDone = checks.filter((c) => c.state === 'done' || c.state === 'skipped').length;
  const checkNow = checks.find((c) => c.state === 'active');
  const stopping = !!s.stopRequestedAt || p.stopping === 'asked';
  const quiet = quietness(p.activeAt);
  const toast = useToast();
  const [asked, setAsked] = useState(false);
  const stop = async () => {
    setAsked(true);
    try {
      await api.stopScan(s.id);
    } catch (e) {
      setAsked(false);
      toast((e as Error).message, true);
    }
  };
  return (
    <>
      <div className="page-head">
        <div style={{ flex: '1 1 420px', minWidth: 0 }}>
          <div className="eyebrow lead">{stopping ? tr('Stopping', 'جارٍ الإيقاف') : tr('Scan in progress', 'الفحص قيد التشغيل')}</div>
          <h1><span dir="ltr">{hostOf(s.target)}</span></h1>
          <div className="sub">{tr('You can leave this page — the scan keeps running and appears in Scans when it finishes.', 'يمكنك مغادرة هذه الصفحة — يستمر الفحص ويظهر في الفحوصات عند انتهائه.')}</div>
        </div>
        <div className="row" style={{ gap: 14 }}>
          <button className="btn sm" disabled={asked || stopping} title={tr('Ends the scan now and keeps what it has found so far.', 'ينهي الفحص الآن ويحتفظ بما وجده حتى الآن.')} onClick={() => void stop()}>
            {asked || stopping ? tr('Stopping…', 'جارٍ الإيقاف…') : tr('Stop scan', 'إيقاف الفحص')}
          </button>
          <div className="num" style={{ fontSize: 34, fontWeight: 700, letterSpacing: '-0.03em' }}>
            {p.percent ?? 0}%
          </div>
        </div>
      </div>
      <div className="panel">
        <div className="panel-pad" style={{ paddingBottom: 14 }}>
          <div className="muted ellipsis" style={{ marginBottom: 10 }}>
            {stopping
              ? tr('Finishing up and saving what it found…', 'جارٍ الإنهاء وحفظ ما تم العثور عليه…')
              : s.status === 'queued'
                ? tr('Waiting for a worker…', 'بانتظار خادم متاح…')
                : checkNow
                  ? tr(p.message ?? stepName(checkNow.key, 'en'), stepName(checkNow.key, 'ar'))
                  : (p.message ?? tr('Starting…', 'جارٍ البدء…'))}
          </div>
          <Bar value={Math.max(2, p.percent ?? 0)} color="var(--info)" />
          {p.activeAt ? (
            <div className={quiet === 'moving' ? 'faint' : undefined} style={{ fontSize: 12, marginTop: 8, color: quiet === 'moving' ? undefined : 'var(--verdict-risks)' }}>
              {quiet === 'moving'
                ? tr(`Last activity ${duration(p.activeAt, null)} ago`, `آخر نشاط قبل ${duration(p.activeAt, null)}`)
                : quiet === 'slow'
                  ? tr(`Nothing has moved for ${duration(p.activeAt, null)}. If it stays like this for 5 minutes, Proov closes this check and moves on.`, `لم يتغير شيء منذ ${duration(p.activeAt, null)}. إذا استمر ذلك 5 دقائق، يغلق Proov هذا الفحص وينتقل إلى التالي.`)
                  : tr(`Nothing has moved for ${duration(p.activeAt, null)}, so the worker may have stopped. It is picked up again when a worker returns.`, `لم يتغير شيء منذ ${duration(p.activeAt, null)}، فربما توقف الخادم. سيُستأنف الفحص عند عودته.`)}
            </div>
          ) : null}
        </div>
        <div className="grid-cells scan-steps" style={{ borderTop: '1px solid var(--border)' }}>
          {STEPS.map((st, i) => {
            const state = i < cur ? 'done' : i === cur ? 'active' : 'todo';
            const hint = st.key === 'steps' && checks.length ? tr(`${checksDone} of ${checks.length} done`, `اكتمل ${checksDone} من ${checks.length}`) : st.key === 'pages' && p.pagesTotal ? tr(`${p.pagesDone ?? 0} of ${p.pagesTotal} pages`, `${p.pagesDone ?? 0} من ${p.pagesTotal} صفحة`) : st.key === 'crawl' && p.stage === 'crawl' && p.pagesDone ? tr(`${p.pagesDone} found`, `تم اكتشاف ${p.pagesDone}`) : st.hint();
            return (
              <div key={st.key} className="stat" style={{ padding: '12px 14px', background: state === 'active' ? 'color-mix(in srgb, var(--info) 7%, var(--surface))' : undefined }}>
                <div className="row" style={{ gap: 7, fontWeight: 600, fontSize: 12.5, color: state === 'todo' ? 'var(--text-faint)' : 'var(--text)' }}>
                  {state === 'done' ? <CheckCircle2 size={14} color="var(--verdict-ready)" /> : state === 'active' ? <RefreshCcw size={13} className="spin" color="var(--info)" /> : <span className="dot not-tested" />}
                  {st.label()}
                </div>
                <div className="faint" style={{ fontSize: 11.5, marginTop: 4 }}>
                  {hint}
                </div>
              </div>
            );
          })}
        </div>
        <div className="grid-cells cols-4" style={{ borderTop: '1px solid var(--border)' }}>
          <Stat label={tr('Pages tested', 'الصفحات المختبرة')} value={p.pagesTotal ? `${p.pagesDone ?? 0}/${p.pagesTotal}` : '—'} />
          {checkNow ? (
            <Stat label={tr('Checking now', 'يفحص الآن')} value={duration(checkNow.startedAt, null)} hint={stepName(checkNow.key, currentLang())} />
          ) : (
            <Stat label={tr('Testing now', 'قيد الاختبار الآن')} value={p.active?.length ?? 0} hint={tr('pages at the same time', 'صفحات في الوقت نفسه')} />
          )}
          <Stat label={tr('Raw results', 'النتائج الأولية')} value={p.issuesSoFar ?? '—'} hint={tr('before grouping and verifying', 'قبل التجميع والتحقق')} />
          <Stat label={tr('Elapsed', 'الوقت المنقضي')} value={duration(s.startedAt, null)} />
        </div>
      </div>
      {s.questions?.length ? <ScanQuestions scanId={s.id} questions={s.questions} /> : null}

      {pages.length || p.liveShot ? (
        <div className="live-grid" style={{ marginTop: 16 }}>
          <div className="live-column">
          {checks.length ? (
            <div className="panel">
              <div className="panel-head">
                <span className="title">{tr('More checks', 'فحوصات إضافية')}</span>
                <span className="faint" style={{ fontSize: 12 }}>
                  {tr(`${checksDone} of ${checks.length} done`, `اكتمل ${checksDone} من ${checks.length}`)}
                </span>
              </div>
              <div>
                {checks.map((c) => (
                  <div key={c.key} className="item" style={{ padding: '7px 18px' }}>
                    {c.state === 'active' ? (
                      <RefreshCcw size={13} className="spin" color="var(--info)" />
                    ) : c.state === 'done' ? (
                      <CheckCircle2 size={13} color="var(--verdict-ready)" />
                    ) : c.state === 'skipped' ? (
                      <AlertTriangle size={13} color="var(--verdict-risks)" />
                    ) : (
                      <span className="dot not-tested" style={{ opacity: 0.5 }} />
                    )}
                    <span className={`ellipsis ${c.state === 'todo' ? 'faint' : 'muted'}`} style={{ flex: 1, fontSize: 13 }}>
                      {stepName(c.key, currentLang())}
                    </span>
                    <span className="faint num" style={{ fontSize: 12, textAlign: 'end' }}>
                      {c.state === 'active'
                        ? duration(c.startedAt, null)
                        : c.state === 'done'
                          ? duration(new Date(0).toISOString(), new Date(c.ms ?? 0).toISOString())
                          : c.state === 'todo'
                            ? tr('if it applies', 'إن انطبق')
                            : c.note === 'unavailable'
                              ? tr('cannot run on this server', 'لا يعمل على هذا الخادم')
                              : c.note === 'hung'
                                ? tr('stopped responding', 'توقف عن الاستجابة')
                                : c.note === 'time'
                                  ? tr('out of time', 'انتهى الوقت')
                                  : tr('stopped', 'أُوقف')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
          <div className="panel">
            <div className="panel-head">
              <span className="title">{tr('Pages', 'الصفحات')}</span>
              <span className="faint" style={{ fontSize: 12 }}>
                {tr(`${done} of ${pages.length} done · grouped by kind`, `اكتمل ${done} من ${pages.length} · مجمّعة حسب النوع`)}
              </span>
            </div>
            <div style={{ maxHeight: 520, overflow: 'auto' }}>
              {[...groups.entries()].map(([kind, list]) => (
                <div key={kind}>
                  <div className="eyebrow" style={{ padding: '10px 18px 4px' }}>
                    {kind} · {list.length}
                  </div>
                  {list.map((pg) => (
                    <div key={`${pg.role ?? ''}|${pg.url}`} className="item" style={{ padding: '7px 18px' }}>
                      {pg.state === 'testing' ? (
                        <RefreshCcw size={13} className="spin" color="var(--info)" />
                      ) : pg.state === 'done' ? (
                        <span className={`dot ${pg.issues ? 'issues' : 'pass'}`} />
                      ) : pg.state === 'error' ? (
                        <AlertTriangle size={13} color="var(--verdict-risks)" />
                      ) : (
                        <span className="dot not-tested" style={{ opacity: 0.5 }} />
                      )}
                      <span className={`ellipsis ${pg.state === 'queued' ? 'faint' : 'muted'}`} style={{ flex: 1, fontSize: 13 }} dir="ltr">
                        {shortUrl(pg.url)}
                      </span>
                      {pg.role ? (
                        <span className="badge" style={{ fontSize: 10.5 }} title={tr(`Tested logged in as "${pg.role}"`, `اختُبرت بعد تسجيل الدخول بحساب «${pg.role}»`)}>
                          <Lock size={10} /> {pg.role}
                        </span>
                      ) : null}
                      {pg.full ? <span className="badge" style={{ fontSize: 10.5 }}>{tr('full', 'كامل')}</span> : null}
                      <span className="faint num" style={{ fontSize: 12, minWidth: 64, textAlign: 'end' }}>
                        {pg.state === 'testing' ? tr('testing…', 'قيد الاختبار…') : pg.state === 'queued' ? tr('queued', 'في الانتظار') : pg.state === 'error' ? tr('untestable', 'تعذّر الاختبار') : pg.issues ? tr(plural(pg.issues, 'result'), `${pg.issues} نتيجة`) : tr('clean', 'سليمة')}
                      </span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
          </div>
          <div className="panel">
            <div className="panel-head">
              {pictureIsLive(p.liveAt) ? <span className="live-badge">{tr('Live', 'مباشر')}</span> : <span className="title">{tr('Latest picture', 'أحدث لقطة')}</span>}
              <span className="faint ellipsis" style={{ flex: 1, fontSize: 12 }} dir={p.liveUrl ?? p.recent?.[0] ? 'ltr' : undefined}>
                {p.liveUrl ? shortUrl(p.liveUrl) : p.recent?.[0] ? shortUrl(p.recent[0].url) : tr('waiting for the first page', 'بانتظار الصفحة الأولى')}
              </span>
              {p.liveAt && !pictureIsLive(p.liveAt) ? (
                <span className="faint num" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                  {tr(`${duration(p.liveAt, null)} ago`, `قبل ${duration(p.liveAt, null)}`)}
                </span>
              ) : null}
            </div>
            <div style={{ padding: 14 }}>
              {p.liveShot ? (
                <div className="shot-frame">
                  <img src={p.liveShot} alt={tr('The page tested most recently', 'آخر صفحة تم اختبارها')} />
                </div>
              ) : (
                <Skeleton h={320} />
              )}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

// ------------------------------------------------------------------------------------- failed
function Failed({ detail }: { detail: ScanDetail }) {
  const s = detail.scan;
  const toast = useToast();
  const m = /^Scan error during (\w+): (.*)$/.exec(s.error ?? '');
  const step = m ? STEPS[stepIndex(m[1])]?.label() ?? m[1] : null;
  const rerun = async () => {
    try {
      const { scanId } = await api.startScan(sameScanAgain(s));
      navigate({ name: 'scan', id: scanId, tab: 'overview' });
    } catch (e) {
      toast((e as Error).message, true);
    }
  };
  return (
    <>
      <div className="page-head">
        <div>
          <VerdictBadge value="failed" />
          <h1><span dir="ltr">{hostOf(s.target)}</span></h1>
        </div>
      </div>
      <div className="panel panel-pad" style={{ borderColor: 'color-mix(in srgb, var(--verdict-not-ready) 40%, var(--border))' }}>
        <div style={{ fontWeight: 600, color: 'var(--verdict-not-ready)' }}>{step ? tr(`The scan stopped during “${step}”`, `توقف الفحص أثناء «${step}»`) : tr('The scan could not run', 'تعذّر تشغيل الفحص')}</div>
        <div className="muted" style={{ marginTop: 6 }}>
          {m ? m[2] : s.error}
        </div>
        <div className="faint" style={{ marginTop: 10, fontSize: 12.5 }}>
          {tr('A failed scan is never charged. Network or storage hiccups usually pass — run it again.', 'الفحص الفاشل لا يُحتسب أبدًا. أعطال الشبكة أو التخزين غالبًا ما تكون مؤقتة — شغّله مرة أخرى.')}
        </div>
        <div className="row" style={{ marginTop: 14 }}>
          <button className="btn primary sm" onClick={() => void rerun()}>
            <RefreshCcw size={13} /> {tr('Run again', 'إعادة الفحص')}
          </button>
          <a className="btn sm" href="#/scans">
            {tr('All scans', 'كل الفحوصات')}
          </a>
        </div>
      </div>
    </>
  );
}

// ------------------------------------------------------------------------------------- result
function Result({ detail, tab }: { detail: ScanDetail; tab: string }) {
  const [findings, setFindings] = useState(detail.findings);
  const [verdict, setVerdict] = useState({ verdict: detail.scan.verdict ?? 'ready-with-risks', reasons: detail.scan.verdictReasons ?? [] });
  const [openFinding, setOpenFinding] = useState<Finding | null>(null);
  const [openPage, setOpenPage] = useState<PageResult | null>(null);
  const [dialog, setDialog] = useState<'share' | 'monitor' | 'missed' | null>(null);
  const { copy, view } = useCopy();
  const toast = useToast();
  const s = detail.scan;
  const score = overallScore(s.scores);
  const counts = severityCounts(findings);
  const bugs = findings.filter((f) => (f.type ?? 'bug') === 'bug');
  const review = findings.filter((f) => f.type === 'needs-review');
  const cov = (s.coverage ?? {}) as Record<string, unknown>;
  const ctx = (cov['context'] ?? {}) as { engine?: string | null; engines?: string[]; screens?: string[]; locales?: string[]; environment?: string };
  // Engine names without build numbers: "Chromium 130 · WebKit 18 · Firefox 131".
  const browsers = (ctx.engines?.length ? ctx.engines : ctx.engine ? [ctx.engine] : ['Chromium']).map((e) => e.replace(/^(\S+ \d+)[.\d]*$/, '$1'));
  const checklist = s.checklist ?? [];
  const pagesTested = Number(cov['pagesTested'] ?? detail.pages.length);
  const checksRun = cov['checksRun'] as { checked: number; of: number } | undefined;
  const headline = verdictHeadline({
    verdict: verdict.verdict,
    openBySeverity: counts,
    failedBlocking: checklist.filter((c) => c.blocking && c.state === 'failed').length,
    notTestableBlocking: checklist.filter((c) => c.blocking && c.state === 'not-testable').length,
    pagesTested,
    pagesTotal: Number(cov['pagesDiscovered'] ?? pagesTested),
  });

  const onChanged = useCallback((f: Finding, v?: VerdictUpdate) => {
    setFindings((list) => list.map((x) => (x.id === f.id ? f : x)));
    setOpenFinding((cur) => (cur && cur.id === f.id ? f : cur));
    if (v) setVerdict({ verdict: v.verdict as Verdict, reasons: v.reasons });
  }, []);

  const rerun = async () => {
    try {
      const { scanId } = await api.startScan(sameScanAgain(s));
      navigate({ name: 'scan', id: scanId, tab: 'overview' });
    } catch (e) {
      toast((e as Error).message, true);
    }
  };

  const rep = (mode: string, lang: string, pdf = false) => `/api/scans/${s.id}/report${pdf ? '.pdf' : ''}?mode=${mode}&lang=${lang}`;
  const tabCount: Record<string, number> = { findings: bugs.length + review.length, pages: detail.pages.length, forms: (cov['forms'] as FormsCoverage | undefined)?.found ?? 0, api: (cov['api'] as ApiCoverage | undefined)?.endpoints.length ?? 0 };
  const activeTab = tab === 'issues' ? 'findings' : tab;

  return (
    <>
      <div className="page-head">
        <div style={{ flex: '1 1 460px', minWidth: 0 }}>
          <div className="eyebrow">{siteKindText(s.profile) || tr('Website', 'موقع ويب')}</div>
          <h1><span dir="ltr">{hostOf(s.target)}</span></h1>
          <div className="row wrap" style={{ gap: 10, marginTop: 10 }}>
            <VerdictBadge value={verdict.verdict} large />
            <span style={{ fontSize: 15, fontWeight: 500 }}>{headline}</span>
          </div>
          {/* How the scan ran, in one quiet line: when, which browser, how many screens and languages. */}
          <div className="meta-line">
            <span>{dateTimeText(s.finishedAt ?? s.createdAt)}</span>
            <span title={(ctx.engines ?? [ctx.engine ?? '']).join(' · ')}>{browsers.map((b) => b.replace(/ \d+$/, '')).join(' · ')}</span>
            <span>{tr(`${ctx.screens?.length ?? 3} screens`, `${ctx.screens?.length ?? 3} شاشة`)}</span>
            {(ctx.locales ?? s.profile?.locales ?? []).length ? <span>{(ctx.locales ?? s.profile?.locales ?? []).join(', ')}</span> : null}
          </div>
        </div>
        <div className="score-block">
          <ScoreRing score={score} />
          <div className="stack" style={{ gap: 6 }}>
            <div className="row" style={{ gap: 10 }}>
              <span className="eyebrow">{tr('Score', 'الدرجة')}</span>
              <Grade score={score} large />
            </div>
            {checksRun ? (
              <div className="faint" style={{ fontSize: 12 }}>
                {typeof cov['tooLittleTested'] === 'string'
                  ? tr(`Too little tested for a score: ${checksRun.checked} of ${checksRun.of} checks`, `اختُبر القليل فلا درجة: ${checksRun.checked} من ${checksRun.of} فحصًا`)
                  : tr(`From ${checksRun.checked} of ${checksRun.of} checks on ${pagesTested} pages`, `من ${checksRun.checked} من ${checksRun.of} فحصًا على ${pagesTested} صفحة`)}
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <div className="toolbar">
        <button className="btn primary sm" onClick={() => void rerun()}>
          <RefreshCcw size={13} /> {tr('Run again', 'إعادة الفحص')}
        </button>
        <Menu
          label={tr('Reports', 'التقارير')}
          icon={<FileText size={14} />}
          items={[
            // Every name in the screen's language; the grey line says which language the report is in.
            { label: tr('Developer report', 'تقرير المطوّر'), hint: tr('English · HTML', 'بالإنجليزية · HTML'), href: rep('developer', 'en') },
            { label: tr('Developer report', 'تقرير المطوّر'), hint: tr('Arabic · HTML', 'بالعربية · HTML'), href: rep('developer', 'ar') },
            { label: tr('Owner summary', 'ملخّص المالك'), hint: tr('English · business language', 'بالإنجليزية · بلغة غير تقنية'), href: rep('owner', 'en') },
            { label: tr('Owner summary', 'ملخّص المالك'), hint: tr('Arabic · business language', 'بالعربية · بلغة غير تقنية'), href: rep('owner', 'ar') },
            { label: tr('Developer report (PDF)', 'تقرير المطوّر (PDF)'), hint: tr('English · PDF', 'بالإنجليزية · PDF'), href: rep('developer', 'en', true) },
            { label: tr('Owner summary (PDF)', 'ملخّص المالك (PDF)'), hint: tr('Arabic · PDF', 'بالعربية · PDF'), href: rep('owner', 'ar', true) },
          ]}
        />
        <Menu
          label={tr('Export', 'تصدير')}
          icon={<Download size={14} />}
          items={[
            { label: tr('Copy all fix prompts', 'نسخ كل أوامر الإصلاح'), hint: tr('for Cursor / Claude Code / Copilot', 'لـ Cursor / Claude Code / Copilot'), icon: <ClipboardCopy size={13} />, onClick: () => void copy(tr('Fix prompts', 'أوامر الإصلاح'), api.allFixPrompts(s.id)) },
            { label: tr('Fix prompts (.md)', 'أوامر الإصلاح (.md)'), href: `/api/scans/${s.id}/fix-prompts.md` },
            { label: tr('Findings (CSV)', 'النتائج (CSV)'), hint: tr('Excel, Sheets, CSV import in Jira / Linear', 'Excel وSheets والاستيراد عبر CSV في Jira / Linear'), href: `/api/scans/${s.id}/findings.csv` },
            { label: tr('Findings (JSON)', 'النتائج (JSON)'), href: `/api/scans/${s.id}/export.json` },
            { label: 'JUnit XML', hint: tr('CI test report', 'تقرير اختبار لـ CI'), href: `/api/scans/${s.id}/junit.xml` },
            { label: tr('Evidence bundle (.zip)', 'حزمة الأدلة (.zip)'), hint: tr('reports + screenshots + SHA-256 manifest', 'التقارير + لقطات الشاشة + بيان SHA-256'), href: `/api/scans/${s.id}/evidence.zip` },
            { label: tr('Playwright tests (.zip)', 'اختبارات Playwright (.zip)'), hint: tr('a test per page + a regression test per bug, for your repo', 'اختبار لكل صفحة + اختبار تراجع لكل خطأ، لمستودعك'), href: `/api/scans/${s.id}/playwright.zip` },
          ]}
        />
        <button className="btn sm" onClick={() => setDialog('share')}>
          <Share2 size={14} /> {tr('Share', 'مشاركة')}
        </button>
        <button className="btn sm" onClick={() => setDialog('monitor')}>
          <Bell size={14} /> {tr('Monitor', 'مراقبة')}
        </button>
        <span className="sp" />
        {s.status === 'done' ? (
          <button className="btn ghost sm" onClick={() => setDialog('missed')} title={tr('Tell Proov about a bug this scan did not report', 'أخبر Proov عن خطأ لم يذكره هذا الفحص')}>
            <Bug size={14} /> {tr('Missed a bug?', 'فاتنا خطأ؟')}
          </button>
        ) : null}
      </div>

      <div className="panel">
        <div className="kpi">
          {/* Four severity counts need two columns of the strip. */}
          <div style={{ gridColumn: 'span 2' }}>
            <div className="k">{tr('Bugs', 'الأخطاء')}</div>
            <div className="val row" style={{ gap: 6 }}>
              {(['S1', 'S2', 'S3', 'S4'] as Severity[]).map((k) => (
                <span key={k} className="row" style={{ gap: 3 }} title={SEVERITY_LABEL[k]}>
                  <SeverityTag value={k} />
                  <span className="num">{counts[k]}</span>
                </span>
              ))}
            </div>
          </div>
          <div>
            <div className="k">{tr('Needs review', 'بحاجة إلى مراجعة')}</div>
            <div className="val num">{review.length}</div>
          </div>
          <div>
            <div className="k">{tr('Pages', 'الصفحات')}</div>
            <div className="val num">
              {pagesTested}
              <span className="faint"> / {String(cov['pagesDiscovered'] ?? pagesTested)}</span>
            </div>
          </div>
          <div>
            <div className="k">{tr('Since last scan', 'منذ الفحص السابق')}</div>
            <div className="val nowrap">
              <span style={detail.fixed.length ? { color: 'var(--verdict-ready)' } : undefined}>
                {detail.fixed.length} {tr('fixed', 'أُصلحت')}
              </span>
              <span className="faint"> · </span>
              {findings.filter((f) => f.historyStatus === 'new' && (f.type ?? 'bug') === 'bug').length} {tr('new', 'جديدة')}
            </div>
          </div>
          <div>
            <div className="k">{tr('Duration', 'المدة')}</div>
            <div className="val num">{duration(s.startedAt, s.finishedAt)}</div>
          </div>
          <div>
            <div className="k">{tr('Last 5 scans', 'آخر 5 فحوصات')}</div>
            <div className="val">
              <HistorySquares items={detail.history ?? []} current={s.id} />
            </div>
          </div>
        </div>
      </div>

      <nav className="tabs">
        {TABS.map((t) => (
          <a key={t.key} className={activeTab === t.key ? 'on' : ''} href={href({ name: 'scan', id: s.id, tab: t.key })}>
            {t.icon}
            {t.label()}
            {tabCount[t.key] !== undefined ? <span className="n">{tabCount[t.key]}</span> : null}
          </a>
        ))}
      </nav>

      {activeTab === 'findings' ? (
        <FindingsTab findings={findings} pages={detail.pages} onChanged={onChanged} onOpenDrawer={setOpenFinding} tracker={detail.tracker} />
      ) : activeTab === 'pages' ? (
        <PagesTab pages={detail.pages} appStates={(cov['appMap'] as AppState[] | undefined) ?? []} onOpen={setOpenPage} />
      ) : activeTab === 'forms' ? (
        <FormsTab forms={cov['forms'] as FormsCoverage | undefined} scanId={s.id} />
      ) : activeTab === 'api' ? (
        <ApiTab api={cov['api'] as ApiCoverage | undefined} />
      ) : activeTab === 'load' ? (
        <LoadTab report={cov['concurrency'] as ConcurrencyReport | undefined} />
      ) : activeTab === 'checklist' ? (
        <ChecklistTab detail={detail} />
      ) : activeTab === 'coverage' ? (
        <CoverageTab detail={detail} onOpenPage={setOpenPage} />
      ) : (
        <SummaryTab detail={detail} findings={findings} verdict={verdict} />
      )}

      {openFinding ? <IssueDrawer finding={openFinding} pages={detail.pages} onClose={() => setOpenFinding(null)} onChanged={onChanged} /> : null}
      {openPage ? (
        <PageDrawer
          page={openPage}
          findings={findings}
          onClose={() => setOpenPage(null)}
          onOpenFinding={(f) => {
            setOpenPage(null);
            setOpenFinding(f);
          }}
        />
      ) : null}
      {dialog === 'share' ? <ShareDialog scanId={s.id} onClose={() => setDialog(null)} /> : null}
      {dialog === 'monitor' ? <MonitorDialog target={s.target} onClose={() => setDialog(null)} /> : null}
      {dialog === 'missed' ? <MissedDialog scanId={s.id} target={s.target} onClose={() => setDialog(null)} /> : null}
      {view}
    </>
  );
}

const OUTCOME = {
  passed: { cls: 'badge v-ready', icon: <CheckCircle2 size={12} />, label: () => tr('Works', 'يعمل') },
  failed: { cls: 'badge v-not-ready', icon: <XCircle size={12} />, label: () => tr('Does not work', 'لا يعمل') },
  'not-verified': { cls: 'badge', icon: <CircleDashed size={12} />, label: () => tr('Not verified', 'لم يُتحقَّق منه') },
} as const;

/** The change this scan tested: its ticket and branch, then each check and how it went. */
function ChangeTestPanel({ change }: { change: ChangeTest }) {
  const passed = change.results.filter((r) => r.outcome === 'passed').length;
  const ticketUrl = change.ticket?.url && /^https?:\/\//i.test(change.ticket.url) ? change.ticket.url : null;
  const about = [change.branch, change.files ? tr(`${change.files} files changed`, `${change.files} ملفات تغيّرت`) : ''].filter(Boolean).join(' · ');
  return (
    <div className="panel">
      <div className="panel-head">
        <ListChecks size={15} />
        <span className="title">{tr('The change tested', 'التغيير المُختبَر')}</span>
        {change.results.length ? (
          <span className="faint" style={{ fontSize: 12 }}>
            {tr(`${passed} of ${change.results.length} checks work`, `${passed} من ${change.results.length} فحوص تعمل`)}
          </span>
        ) : null}
      </div>
      <div className="panel-pad stack" style={{ gap: 6 }}>
        {change.ticket ? (
          <div dir="auto">
            {ticketUrl ? (
              <a href={ticketUrl} target="_blank" rel="noopener noreferrer">
                {change.ticket.key}
              </a>
            ) : (
              <b>{change.ticket.key}</b>
            )}{' '}
            — {change.ticket.title}
          </div>
        ) : null}
        {change.title && change.title !== change.ticket?.title ? <div dir="auto">{change.title}</div> : null}
        {about ? (
          <div className="faint mono" style={{ fontSize: 12 }} dir="ltr">
            {about}
          </div>
        ) : null}
        {change.summary ? (
          <div className="muted" dir="auto" style={{ whiteSpace: 'pre-wrap' }}>
            {change.summary}
          </div>
        ) : null}
      </div>
      <CheckResults results={change.results} notes={change.notes} none={tr('No checks were run for the change.', 'لم تُشغَّل فحوص للتغيير.')} />
    </div>
  );
}

/** The main journeys walked across pages, each with how it went. */
function JourneysPanel({ journeys }: { journeys: Journeys }) {
  const passed = journeys.results.filter((r) => r.outcome === 'passed').length;
  return (
    <div className="panel">
      <div className="panel-head">
        <Route size={15} />
        <span className="title">{tr('Main journeys', 'الرحلات الرئيسية')}</span>
        {journeys.results.length ? (
          <span className="faint" style={{ fontSize: 12 }}>
            {tr(`${passed} of ${journeys.results.length} work`, `${passed} من ${journeys.results.length} تعمل`)}
          </span>
        ) : null}
      </div>
      <CheckResults results={journeys.results} notes={journeys.notes} none={tr('No journey could be walked.', 'لم يُمكن السير في أي رحلة.')} />
    </div>
  );
}

/** Checks walked in the browser (a change's or a journey): outcome, proof, reason, steps, picture. */
function CheckResults({ results, notes, none }: { results: ChangeCheck[]; notes: string[]; none: string }) {
  const viewer = useShotViewer();
  const shots: Shot[] = [];
  const shotAt = results.map((r) => {
    if (!r.shotSrc) return -1;
    const o = OUTCOME[r.outcome];
    shots.push({
      src: r.shotSrc,
      alt: tr(`The page at the end of "${r.name}"`, `الصفحة في نهاية "${r.name}"`),
      caption: (
        <span className="row wrap" style={{ gap: 8 }}>
          <span className={o.cls}>
            {o.icon} {o.label()}
          </span>
          <b dir="auto">{r.name}</b>
          {r.role ? <span className="faint">· {r.role}</span> : null}
        </span>
      ),
    });
    return shots.length - 1;
  });
  return (
    <div className="list">
      {results.map((r, i) => {
        const o = OUTCOME[r.outcome];
        const shot = shots[shotAt[i] ?? -1];
        return (
          <div key={i} className="item" style={{ alignItems: 'flex-start' }}>
            <span className={o.cls} style={{ flex: 'none' }}>
              {o.icon} {o.label()}
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div dir="auto">
                <b>{r.name}</b>
                {r.role ? <span className="faint"> · {r.role}</span> : null}
              </div>
              <div className="faint" style={{ fontSize: 12 }} dir="auto">
                {tr('When it works: ', 'عندما يعمل: ')}
                {r.verify}
              </div>
              {(r.owner ?? []).map((a) => (
                <div key={a.ask} className="faint" style={{ fontSize: 12 }} dir="auto">
                  {tr('With your answer: ', 'بإجابتك: ')}
                  {a.ask} → {a.answer}
                </div>
              ))}
              {r.reason && r.outcome !== 'passed' ? (
                <div className="muted" style={{ fontSize: 12.5 }} dir="auto">
                  {r.reason}
                </div>
              ) : null}
              {r.steps.length ? (
                <details style={{ fontSize: 12.5 }}>
                  <summary className="faint">{tr(`${r.steps.length} steps`, `${r.steps.length} خطوات`)}</summary>
                  <ol style={{ margin: '4px 0 0', paddingInlineStart: 18 }} dir="ltr">
                    {r.steps.map((st, k) => (
                      <li key={k}>{st.replace(/^\d+\.\s*/, '')}</li>
                    ))}
                  </ol>
                </details>
              ) : null}
            </div>
            {shot ? (
              <button type="button" className="shot-frame" style={{ flex: 'none', width: 120, borderRadius: 6 }} onClick={() => viewer.show(shots, shots.indexOf(shot))} title={tr('View larger', 'عرض أكبر')}>
                <img src={shot.src} alt={shot.alt} />
              </button>
            ) : null}
          </div>
        );
      })}
      {!results.length ? <div className="item muted">{none}</div> : null}
      {notes.map((n) => (
        <div key={n} className="item faint" style={{ fontSize: 12.5 }} dir="auto">
          {n}
        </div>
      ))}
      {viewer.view}
    </div>
  );
}

function SummaryTab({ detail, findings, verdict }: { detail: ScanDetail; findings: Finding[]; verdict: { verdict: string; reasons: string[] } }) {
  const s = detail.scan;
  const open = findings.filter((f) => (f.type ?? 'bug') === 'bug' && (f.customerStatus ?? 'open') === 'open');
  const urgent = open.filter((f) => f.severity === 'S1' || f.severity === 'S2');
  const review = findings.filter((f) => f.type === 'needs-review');
  const scores = Object.entries(s.scores ?? {});
  const cov = (s.coverage ?? {}) as Record<string, unknown>;
  const notCovered = (cov['notCovered'] as string[] | undefined) ?? [];
  const logins = (cov['logins'] as LoginCoverage[] | undefined) ?? [];
  const toFindings = href({ name: 'scan', id: s.id, tab: 'findings' });
  return (
    <div className="two-col">
      <div className="stack" style={{ gap: 16 }}>
        {detail.change ? <ChangeTestPanel change={detail.change} /> : null}
        {detail.journeys ? <JourneysPanel journeys={detail.journeys} /> : null}
        <div className="panel">
          <div className="panel-head">
            <VerdictBadge value={verdict.verdict} />
            <span className="title">{tr('Why this verdict', 'سبب هذا الحكم')}</span>
            <span className="sp" />
            <a className="btn ghost sm" href={href({ name: 'scan', id: s.id, tab: 'checklist' })}>
              {tr('Go-live checklist', 'قائمة الإطلاق')} <ArrowRight size={13} className="flip-rtl" />
            </a>
          </div>
          <div className="list">
            {verdict.reasons.length ? (
              verdict.reasons.map((r) => (
                <div key={r} className="item muted">
                  <AlertTriangle size={14} color={verdict.verdict === 'not-ready' ? 'var(--verdict-not-ready)' : 'var(--verdict-risks)'} style={{ flex: 'none' }} />
                  <span dir="auto">{r}</span>
                </div>
              ))
            ) : (
              <div className="item muted">
                <CheckCircle2 size={14} color="var(--verdict-ready)" /> {tr('Every blocking check passed and no open bug blocks going live.', 'اجتازت كل الفحوصات الحاسمة، ولا يوجد خطأ مفتوح يمنع الإطلاق.')}
              </div>
            )}
          </div>
        </div>

        <div className="panel">
          <div className="panel-head">
            <span className="title">{tr('Fix first', 'أصلح أولًا')}</span>
            <span className="faint" style={{ fontSize: 12 }}>
              {tr('blocker and critical bugs', 'الأخطاء المانعة والحرجة')}
            </span>
            <span className="sp" />
            <a className="btn ghost sm" href={toFindings}>
              {tr(`All ${open.length} bugs`, `كل الأخطاء (${open.length})`)} <ArrowRight size={13} className="flip-rtl" />
            </a>
          </div>
          <div className="list">
            {(urgent.length ? urgent : open.slice(0, 5)).slice(0, 6).map((f) => (
              <IssueRow key={f.id} f={f} onOpen={() => (window.location.hash = `${toFindings}?f=${f.id}`)} />
            ))}
            {!open.length ? (
              <Empty icon={<CheckCircle2 size={18} />} title={tr('No open bugs', 'لا توجد أخطاء مفتوحة')}>
                {tr('Nothing verified needs fixing right now.', 'لا يوجد ما يحتاج إلى إصلاح مؤكَّد الآن.')}
              </Empty>
            ) : null}
          </div>
        </div>

        {review.length ? (
          <div className="panel" style={{ borderColor: 'color-mix(in srgb, var(--verdict-risks) 30%, var(--border))' }}>
            <div className="panel-head">
              <span className="title" style={{ color: 'var(--verdict-risks)' }}>
                {tr(`Needs review · ${review.length}`, `بحاجة إلى مراجعة · ${review.length}`)}
              </span>
              <span className="faint" style={{ fontSize: 12 }}>
                {tr('not proven — a person should look', 'غير مؤكَّدة — تحتاج إلى نظرة بشرية')}
              </span>
            </div>
            <div className="list">
              {review.slice(0, 5).map((f) => (
                <IssueRow key={f.id} f={f} onOpen={() => (window.location.hash = `${toFindings}?f=${f.id}`)} />
              ))}
            </div>
          </div>
        ) : null}
      </div>

      <div className="stack" style={{ gap: 16 }}>
        {detail.todos.length ? <TodoCards todos={detail.todos} scan={s} /> : null}
        {logins.length ? <LoginsPanel logins={logins} /> : null}
        {/^https?:/.test(s.target) ? <AppBriefPanel projectId={s.projectId} initial={(cov['appBrief'] as AppBrief | undefined) ?? null} /> : null}
        <ChangedPanel pages={detail.pages} scanId={s.id} />
        <FormsPanel forms={cov['forms'] as FormsCoverage | undefined} scanId={s.id} />
        <div className="panel">
          <div className="panel-head">
            <span className="title">{tr('Score by area', 'الدرجة حسب المجال')}</span>
          </div>
          <div className="list">
            {scores.map(([area, v]) => (
              <div key={area} className="item">
                <span style={{ flex: 1 }}>{AREA_LABEL[area] ?? area}</span>
                <div style={{ width: 110 }}>
                  <Bar value={v ?? 0} color={scoreColor(v)} />
                </div>
                <span className="num muted" style={{ width: 30, textAlign: 'end' }}>
                  {v ?? '—'}
                </span>
                <Grade score={v} />
              </div>
            ))}
          </div>
        </div>
        {detail.fixed.length ? (
          <div className="panel">
            <div className="panel-head">
              <span className="title">{tr(`Fixed since the last scan · ${detail.fixed.length}`, `أُصلحت منذ الفحص السابق · ${detail.fixed.length}`)}</span>
            </div>
            <div className="list">
              {detail.fixed.slice(0, 6).map((f) => (
                <div key={f.title} className="item">
                  <CheckCircle2 size={14} color="var(--verdict-ready)" style={{ flex: 'none' }} />
                  <span className="muted ellipsis" dir="auto">
                    {f.title}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
        {notCovered.length ? (
          <div className="panel">
            <div className="panel-head">
              <span className="title">{tr('Not covered', 'لم يشمله الفحص')}</span>
            </div>
            <div className="list">
              {notCovered.map((n) => (
                <div key={n} className="item muted" style={{ alignItems: 'flex-start', fontSize: 13 }}>
                  <CircleDashed size={14} style={{ flex: 'none', marginTop: 3, color: 'var(--text-faint)' }} />
                  <span dir="auto">{n}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Forms tested in this scan, at a glance. */
function FormsPanel({ forms, scanId }: { forms: FormsCoverage | undefined; scanId: string }) {
  if (!forms?.found) return null;
  const n = formCounts(forms);
  return (
    <div className="panel">
      <div className="panel-head">
        <SquarePen size={14} />
        <span className="title">{tr('Forms', 'النماذج')}</span>
        <span className="sp" />
        <a className="btn ghost sm" href={href({ name: 'scan', id: scanId, tab: 'forms' })}>
          {tr('All cases', 'كل الحالات')} <ArrowRight size={13} className="flip-rtl" />
        </a>
      </div>
      <div className="grid-cells cols-3 mini-stats">
        <div>
          <div className="k">{tr('Tested', 'اختُبرت')}</div>
          <div className="v num">{forms.tested}</div>
          <div className="faint">{plural(n.cases, 'case')}</div>
        </div>
        <div>
          <div className="k">{tr('Problems', 'مشكلات')}</div>
          <div className="v num" style={n.bugs ? { color: 'var(--verdict-not-ready)' } : undefined}>
            {n.bugs}
          </div>
          <div className="faint">{n.bugs ? tr('verified', 'مؤكَّدة') : tr('none found', 'لا شيء')}</div>
        </div>
        <div>
          <div className="k">{tr('To review', 'للمراجعة')}</div>
          <div className="v num" style={n.review ? { color: 'var(--verdict-risks)' } : undefined}>
            {n.review}
          </div>
          <div className="faint">{tr('not proven', 'غير مؤكَّدة')}</div>
        </div>
      </div>
      <div className="list" style={{ borderTop: '1px solid var(--border)' }}>
        <div className="item faint" style={{ fontSize: 12.5 }}>
          {forms.submitted ? tr(`${plural(forms.created, 'test record')} created on the site.`, `أُنشئ ${forms.created} سجل اختبار على الموقع.`) : tr('Sending was off: nothing reached the site.', 'كان الإرسال متوقفًا: لم يصل أي شيء إلى الموقع.')}
        </div>
      </div>
    </div>
  );
}

/** Pages that look different since the previous scan (5% or more of the screen). */
function ChangedPanel({ pages, scanId }: { pages: PageResult[]; scanId: string }) {
  const compared = pages.filter((p) => pageChange(p) !== null);
  if (!compared.length) return null;
  const changed = compared.filter((p) => (pageChange(p) ?? 0) >= 5).sort((a, b) => (pageChange(b) ?? 0) - (pageChange(a) ?? 0));
  return (
    <div className="panel">
      <div className="panel-head">
        <span className="title">{tr('Looks different since the last scan', 'تغيّر مظهرها منذ الفحص السابق')}</span>
        <span className="sp" />
        <a className="btn ghost sm" href={href({ name: 'scan', id: scanId, tab: 'pages' })}>
          {tr('Pages', 'الصفحات')} <ArrowRight size={13} className="flip-rtl" />
        </a>
      </div>
      <div className="list">
        {changed.length ? (
          changed.slice(0, 6).map((p) => (
            <div key={`${p.role ?? ''}|${p.url}`} className="item">
              <span className="ellipsis muted" style={{ flex: 1 }} dir={p.title ? undefined : 'ltr'}>
                {p.title || shortUrl(p.url)}
              </span>
              <span className="num" style={{ color: (pageChange(p) ?? 0) >= 10 ? 'var(--verdict-risks)' : 'inherit' }}>
                {pageChange(p)}%
              </span>
            </div>
          ))
        ) : (
          <div className="item faint">{tr(`All ${plural(compared.length, 'page')} look the same as last time.`, `كل الصفحات (${compared.length}) تبدو كما كانت في الفحص السابق.`)}</div>
        )}
      </div>
    </div>
  );
}

const lines = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean);

/** What Proov understood the app to be for, and the owner's chance to say it in their own words. */
function AppBriefPanel({ projectId, initial }: { projectId: string; initial: AppBrief | null }) {
  const toast = useToast();
  const [brief, setBrief] = useState<AppBrief | null>(initial);
  const [cleared, setCleared] = useState(false);
  // What this scan read is shown at once; the site's brief as it stands now (perhaps corrected since) replaces it.
  useEffect(() => {
    let live = true;
    api.appBrief(projectId).then(
      (r) => live && setBrief(r.brief),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [projectId]);
  const [draft, setDraft] = useState<{ purpose: string; kinds: string[]; things: string; flows: string } | null>(null);
  const edit = () => setDraft({ purpose: brief?.purpose ?? '', kinds: brief?.kinds ?? [], things: (brief?.things ?? []).join('\n'), flows: (brief?.flows ?? []).join('\n') });
  const save = async () => {
    if (!draft) return;
    try {
      setBrief((await api.setAppBrief(projectId, { purpose: draft.purpose, kinds: draft.kinds, things: lines(draft.things), flows: lines(draft.flows) })).brief);
      setCleared(false);
      setDraft(null);
    } catch (e) {
      toast((e as Error).message, true);
    }
  };
  const backToProov = async () => {
    try {
      await api.clearAppBrief(projectId);
      setBrief(null);
      setCleared(true);
      setDraft(null);
    } catch (e) {
      toast((e as Error).message, true);
    }
  };
  const kindName = (k: string) => {
    const found = APP_KINDS.find((kind) => kind.key === k);
    return found ? tr(found.en, found.ar) : k;
  };
  return (
    <div className="panel">
      <div className="panel-head">
        <span className="title">{tr('What the app is for', 'الغرض من التطبيق')}</span>
        <span className="sp" />
        {draft ? null : (
          <button className="btn ghost sm" onClick={edit}>
            {tr('Correct', 'تصحيح')}
          </button>
        )}
      </div>
      {draft ? (
        <div className="stack" style={{ gap: 10, padding: 14 }}>
          <label className="field">
            {tr('Who uses it, and for what', 'من يستخدمه، ولأي غرض')}
            <textarea className="input" rows={2} value={draft.purpose} onChange={(e) => setDraft({ ...draft, purpose: e.target.value })} />
          </label>
          <div className="row wrap" style={{ gap: 8 }}>
            {APP_KINDS.map(({ key }) => (
              <label key={key} className="row" style={{ gap: 4, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={draft.kinds.includes(key)}
                  onChange={(e) => setDraft({ ...draft, kinds: e.target.checked ? [...draft.kinds, key] : draft.kinds.filter((k) => k !== key) })}
                />
                {kindName(key)}
              </label>
            ))}
          </div>
          <label className="field">
            {tr('The main things it keeps, one per line', 'أهم ما يحفظه، واحد في كل سطر')}
            <textarea className="input" rows={3} value={draft.things} onChange={(e) => setDraft({ ...draft, things: e.target.value })} />
          </label>
          <label className="field">
            {tr('The main tasks people do in it, one per line', 'أهم المهام التي ينجزها الناس فيه، واحدة في كل سطر')}
            <textarea className="input" rows={3} value={draft.flows} onChange={(e) => setDraft({ ...draft, flows: e.target.value })} />
          </label>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn sm" onClick={() => void save()}>
              {tr('Save', 'حفظ')}
            </button>
            <button className="btn ghost sm" onClick={() => setDraft(null)}>
              {tr('Cancel', 'إلغاء')}
            </button>
            {brief?.by === 'owner' ? (
              <button className="btn ghost sm" onClick={() => void backToProov()}>
                {tr('Let Proov read it at the next scan', 'دع Proov يقرؤه في الفحص القادم')}
              </button>
            ) : null}
          </div>
        </div>
      ) : brief ? (
        <div className="stack" style={{ gap: 6, padding: 14, fontSize: 13.5 }}>
          <div>{brief.purpose}</div>
          <div className="faint">{brief.kinds.map(kindName).join(' · ')}</div>
          {brief.things.length ? <div className="faint">{tr('Keeps: ', 'يحفظ: ')}{brief.things.join(', ')}</div> : null}
          {brief.flows.length ? <div className="faint">{tr('People: ', 'يقوم الناس بـ: ')}{brief.flows.join('; ')}</div> : null}
          <div className="faint" style={{ fontSize: 12 }}>
            {brief.by === 'owner' ? tr('In your words. Proov tests the app with this in mind.', 'بكلماتك. يختبر Proov التطبيق على هذا الأساس.') : tr('As Proov read it from what the app showed. Correct it if it is wrong.', 'كما قرأه Proov مما عرضه التطبيق. صحّحه إن كان خطأ.')}
          </div>
        </div>
      ) : (
        <div className="faint" style={{ padding: 14, fontSize: 13 }}>
          {cleared
            ? tr('Proov will read what the app is for at its next scan. You can also say it yourself.', 'سيقرأ Proov الغرض من التطبيق في الفحص القادم. ويمكنك أيضًا أن تكتبه بنفسك.')
            : tr('Proov has not worked out what this app is for yet (it needs the AI). You can say it yourself.', 'لم يعرف Proov بعد الغرض من هذا التطبيق (يحتاج إلى الذكاء الاصطناعي). يمكنك أن تكتبه بنفسك.')}
        </div>
      )}
    </div>
  );
}

/** How logging in with each saved test account went. */
function LoginsPanel({ logins }: { logins: LoginCoverage[] }) {
  return (
    <div className="panel">
      <div className="panel-head">
        <Lock size={14} />
        <span className="title">{tr('Logged-in testing', 'الاختبار بعد تسجيل الدخول')}</span>
        <span className="sp" />
        <a className="btn ghost sm" href="#/sites">
          {tr('Test logins', 'حسابات الاختبار')} <ArrowRight size={13} className="flip-rtl" />
        </a>
      </div>
      <div className="list">
        {logins.map((l) => (
          <div key={l.role} className="item" style={{ alignItems: 'flex-start' }}>
            {l.ok ? <CheckCircle2 size={14} color="var(--verdict-ready)" style={{ flex: 'none', marginTop: 3 }} /> : <XCircle size={14} color="var(--verdict-not-ready)" style={{ flex: 'none', marginTop: 3 }} />}
            <div style={{ minWidth: 0 }}>
              <div>
                <b>{l.role}</b>{' '}
                <span className="muted">
                  {l.ok ? `${tr(`— ${plural(l.pages, 'page')} only this account sees`, `— ${l.pages} صفحة لا يراها إلا هذا الحساب`)}${l.relogins ? tr(` · the site ended the session ${l.relogins}×, Proov logged in again`, ` · أنهى الموقع الجلسة ${l.relogins} مرة، وأعاد Proov تسجيل الدخول`) : ''}` : tr('— could not log in', '— تعذّر تسجيل الدخول')}
                </span>
              </div>
              {!l.ok ? (
                <div className="faint" style={{ fontSize: 12.5 }}>
                  {l.message}
                </div>
              ) : l.skippedLinks ? (
                <div className="faint" style={{ fontSize: 12.5 }}>
                  {tr(`${plural(l.skippedLinks, 'link')} not opened (log out, cancel, delete…)`, `لم يُفتح ${l.skippedLinks} رابط (تسجيل الخروج، الإلغاء، الحذف…)`)}
                </div>
              ) : null}
              {l.ok && l.entered === false ? (
                <div className="faint" style={{ fontSize: 12.5 }}>
                  {tr('Logged in, but Proov did not get into the app itself, so it sent no test data there.', 'تم تسجيل الدخول، لكن Proov لم يصل إلى التطبيق نفسه، فلم يرسل إليه بيانات اختبار.')}
                </div>
              ) : null}
              {l.ok && l.app ? (
                <div className="faint" style={{ fontSize: 12.5 }}>
                  {tr('Inside, Proov found: ', 'وجد Proov في الداخل: ')}
                  {l.app}
                </div>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function IssueRow({ f, onOpen, selected = false }: { f: Finding; onOpen: (f: Finding) => void; selected?: boolean }) {
  return (
    <button className={`item click${selected ? ' sel' : ''}`} style={{ width: '100%', border: 0, background: selected ? undefined : 'transparent', textAlign: 'start' }} onClick={() => onOpen(f)}>
      <SeverityTag value={f.severity} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="row" style={{ gap: 8 }}>
          <span className="ellipsis" style={{ fontWeight: 500 }} dir={findingTitle(f).dir}>
            {findingTitle(f).text}
          </span>
          {f.historyStatus === 'new' ? <span className="badge tag-new">{tr('new', 'جديد')}</span> : null}
          {f.historyStatus === 'regressed' ? <span className="badge tag-regressed">{tr('came back', 'عاد مجددًا')}</span> : null}
        </div>
        <div className="row" style={{ gap: 6, fontSize: 12, marginTop: 2, minWidth: 0 }}>
          <CategoryTag value={f.category} />
          <span className="faint ellipsis">
            {shortUrl(f.url)}
            {f.affectedPages && f.affectedPages > 1 ? tr(` · ${f.affectedPages} pages`, ` · ${f.affectedPages} صفحة`) : ''}
            {f.customerStatus && f.customerStatus !== 'open' ? ` · ${f.customerStatus}` : ''}
          </span>
        </div>
      </div>
    </button>
  );
}

const TYPES = [
  { key: 'bug', label: () => tr('Bugs', 'الأخطاء') },
  { key: 'needs-review', label: () => tr('Needs review', 'بحاجة إلى مراجعة') },
  { key: 'notes', label: () => tr('Notes', 'ملاحظات') },
  { key: 'closed', label: () => tr('Accepted', 'مقبولة') },
] as const;
const typeOf = (f: Finding) =>
  f.customerStatus && f.customerStatus !== 'open' ? 'closed' : (f.type ?? 'bug') === 'bug' ? 'bug' : f.type === 'needs-review' ? 'needs-review' : 'notes';

function FindingsTab({
  findings,
  pages,
  onChanged,
  onOpenDrawer,
  tracker,
}: {
  findings: Finding[];
  pages: PageResult[];
  onChanged: (f: Finding, v?: VerdictUpdate) => void;
  onOpenDrawer: (f: Finding) => void;
  tracker: Tracker | null;
}) {
  const preselect = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('f');
  const pre = findings.find((f) => f.id === preselect);
  const [type, setType] = useState<(typeof TYPES)[number]['key']>(pre ? typeOf(pre) : 'bug');
  const [sev, setSev] = useState<Severity | ''>('');
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const ofType = findings.filter((f) => typeOf(f) === type);
  // The areas this tab has, most findings first: the filter only offers what is there.
  const areas = [...ofType.reduce((m, f) => m.set(f.category, (m.get(f.category) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const area = areas.some(([c]) => c === cat) ? cat : '';
  const shown = ofType.filter((f) => (!area || f.category === area) && (!sev || f.severity === sev) && (!q || `${f.title} ${f.titleAr ?? ''} ${f.url}`.toLowerCase().includes(q.toLowerCase())));
  const [selId, setSelId] = useState<string | null>(pre?.id ?? shown[0]?.id ?? null);
  const sel = findings.find((f) => f.id === selId) ?? shown[0];
  const narrow = typeof window !== 'undefined' && window.matchMedia('(max-width: 1000px)').matches;

  return (
    <div className="split">
      <div className="left">
        <div style={{ padding: 12, borderBottom: '1px solid var(--border)' }} className="stack">
          <div className="seg" style={{ alignSelf: 'flex-start' }}>
            {TYPES.map((t) => (
              <button
                key={t.key}
                className={type === t.key ? 'on' : ''}
                onClick={() => {
                  setType(t.key);
                  // Another tab starts with every area: a filter left from the last tab would hide rows silently.
                  setCat('');
                }}
              >
                {t.label()} <span className="faint">{findings.filter((f) => typeOf(f) === t.key).length}</span>
              </button>
            ))}
          </div>
          <div className="row" style={{ gap: 4 }}>
            {(['', 'S1', 'S2', 'S3', 'S4'] as const).map((k) => (
              <button key={k || 'all'} className={`chip${sev === k ? ' on' : ''}`} style={{ padding: '2px 9px' }} onClick={() => setSev(k)} title={k ? SEVERITY_LABEL[k] : tr('All', 'الكل')}>
                {k || tr('All', 'الكل')}
              </button>
            ))}
            <input className="input" style={{ flex: 1, padding: '4px 9px', fontSize: 12.5 }} placeholder={tr('Search', 'بحث')} value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {areas.length > 1 ? (
            <div className="row wrap" style={{ gap: 4 }} role="group" aria-label={tr('Filter by area', 'التصفية حسب المجال')}>
              <button className={`chip${!area ? ' on' : ''}`} style={{ padding: '2px 9px' }} aria-pressed={!area} onClick={() => setCat('')}>
                {tr('All areas', 'كل المجالات')} <span className="faint">{ofType.length}</span>
              </button>
              {areas.map(([c, count]) => (
                <button key={c} className={`chip with-dot cat cat-${c}${area === c ? ' on' : ''}`} style={{ padding: '2px 9px' }} aria-pressed={area === c} onClick={() => setCat(area === c ? '' : c)}>
                  {CATEGORY_LABEL[c] ?? c} <span className="faint">{count}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <div className="list">
          {shown.map((f) => (
            <IssueRow
              key={f.id}
              f={f}
              selected={sel?.id === f.id}
              onOpen={(x) => {
                setSelId(x.id);
                if (narrow) onOpenDrawer(x);
              }}
            />
          ))}
          {!shown.length ? <Empty icon={<CheckCircle2 size={18} />} title={tr('Nothing here', 'لا يوجد شيء هنا')} /> : null}
        </div>
      </div>
      <div className="right">{sel && typeOf(sel) === type ? <FindingDetail key={sel.id} finding={sel} pages={pages} onChanged={onChanged} tracker={tracker} /> : <Empty icon={<Bug size={18} />} title={tr('Select a finding', 'اختر نتيجة')} />}</div>
    </div>
  );
}

function PagesTab({ pages, appStates, onOpen }: { pages: PageResult[]; appStates: AppState[]; onOpen: (p: PageResult) => void }) {
  const [filter, setFilter] = useState<'all' | 'issues' | 'pass' | 'not-tested' | 'logged-in'>('all');
  const sorted = [...pages]
    .filter((p) => filter === 'all' || (filter === 'logged-in' ? !!p.role : p.status === filter))
    .sort((a, b) => b.findings - a.findings);
  const loggedIn = pages.filter((p) => p.role).length;
  // An app often gives every page the same title ("TintWiz"): then the page's path names it,
  // and the title is the quiet line under it.
  const titleUses = pages.reduce((m, p) => m.set(p.title ?? '', (m.get(p.title ?? '') ?? 0) + 1), new Map<string, number>());
  const pathOf = (url: string) => {
    try {
      const u = new URL(url);
      return `${u.pathname}${u.search}` || '/';
    } catch {
      return url;
    }
  };
  return (
    <>
      {/* The app's insides Proov opened (menus, dialogs, panels) are its screens too: shown first, where pages are looked for. */}
      {appStates.length ? (
        <div style={{ marginBottom: 16 }}>
          <AppMap states={appStates} />
        </div>
      ) : null}
      <div className="row wrap" style={{ marginBottom: 14 }}>
        {(['all', 'issues', 'pass', 'not-tested'] as const).map((k) => (
          <button key={k} className={`chip${filter === k ? ' on' : ''}`} onClick={() => setFilter(k)}>
            {{ all: tr('All pages', 'كل الصفحات'), issues: tr('With issues', 'بها مشكلات'), pass: tr('Clean', 'سليمة'), 'not-tested': tr('Not tested', 'لم تُختبر') }[k]} <span className="faint">{k === 'all' ? pages.length : pages.filter((p) => p.status === k).length}</span>
          </button>
        ))}
        {loggedIn ? (
          <button className={`chip${filter === 'logged-in' ? ' on' : ''}`} onClick={() => setFilter('logged-in')}>
            <Lock size={11} /> {tr('Logged in', 'بعد تسجيل الدخول')} <span className="faint">{loggedIn}</span>
          </button>
        ) : null}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 12 }}>
        {sorted.map((p) => {
          const shot = p.shots.find((x) => x.viewport === 'desktop') ?? p.shots[0];
          const screens = p.screens ?? [];
          const fits = screens.filter((x) => x.ok).length;
          const byPath = !p.title || (titleUses.get(p.title) ?? 0) > 2;
          return (
            <button key={`${p.role ?? ''}|${p.url}`} className="panel" style={{ textAlign: 'start', padding: 0, cursor: 'pointer' }} onClick={() => onOpen(p)}>
              <div style={{ height: 150, overflow: 'hidden', background: 'var(--raised)', borderBottom: '1px solid var(--border)' }}>
                {shot ? <img src={shot.src} alt="" loading="lazy" style={{ width: '100%', display: 'block' }} /> : <div className="empty faint" style={{ padding: 50 }}>{p.notTestedReason ?? tr('No screenshot', 'لا توجد لقطة شاشة')}</div>}
              </div>
              <div style={{ padding: '10px 12px' }}>
                <div className="row" style={{ gap: 8 }}>
                  <span className={`dot ${p.status}`} />
                  <span className="ellipsis" style={{ fontWeight: 500 }} dir={byPath ? 'ltr' : 'auto'} title={p.url}>
                    {byPath ? pathOf(p.url) : p.title}
                  </span>
                </div>
                <div className="faint ellipsis" style={{ fontSize: 12, marginTop: 3 }} dir={byPath ? 'auto' : 'ltr'}>
                  {byPath ? p.title || shortUrl(p.url) : shortUrl(p.url)}
                </div>
                <div className="row wrap" style={{ marginTop: 8, fontSize: 12, gap: 6 }}>
                  <span className="badge">{p.depth === 'full' ? tr('full test', 'اختبار كامل') : tr('light', 'خفيف')}</span>
                  {p.role ? (
                    <span className="badge" title={tr(`Tested logged in as "${p.role}"`, `اختُبرت بعد تسجيل الدخول بحساب «${p.role}»`)}>
                      <Lock size={10} /> {p.role}
                    </span>
                  ) : null}
                  {(pageChange(p) ?? 0) >= 1 ? (
                    <span className={`badge${(pageChange(p) ?? 0) >= 10 ? ' v-ready-with-risks' : ''}`} title={tr('Share of the page that looks different since the last scan', 'نسبة ما تغيّر من الصفحة منذ الفحص السابق')}>
                      {tr(`changed ${pageChange(p)}%`, `تغيّر ${pageChange(p)}%`)}
                    </span>
                  ) : null}
                  {screens.length && !p.notTestedReason ? <span className={`badge ${fits === screens.length ? 'v-ready' : 'v-not-ready'}`}>{tr(`${fits}/${screens.length} screens`, `${fits}/${screens.length} شاشة`)}</span> : null}
                  <span className="sp" />
                  {p.notTestedReason ? (
                    <span className="nowrap faint">{tr('not tested', 'لم تُختبر')}</span>
                  ) : (
                    <span className={`nowrap${p.findings ? '' : ' faint'}`}>{tr(plural(p.findings, 'issue'), `${p.findings} مشكلة`)}</span>
                  )}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </>
  );
}

const STATE_LABEL: Record<string, () => string> = { passed: () => tr('Passed', 'ناجح'), failed: () => tr('Failed', 'فاشل'), 'not-testable': () => tr('Not tested', 'لم يُختبر'), 'not-applicable': () => tr('N/A', 'لا ينطبق') };
const STATE_CLASS: Record<string, string> = { passed: 'v-ready', failed: 'v-not-ready', 'not-testable': 'v-ready-with-risks', 'not-applicable': 'v-failed' };

function ChecklistTab({ detail }: { detail: ScanDetail }) {
  const rows = detail.scan.checklist ?? [];
  return (
    <div className="panel">
      <table className="table">
        <thead>
          <tr>
            <th>{tr('Check', 'الفحص')}</th>
            <th>{tr('Blocks go-live', 'يمنع الإطلاق')}</th>
            <th style={{ textAlign: 'end' }}>{tr('Result', 'النتيجة')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.key}>
              <td>
                {c.label}
                {c.note ? (
                  <div className="faint" style={{ fontSize: 12 }}>
                    {c.note}
                  </div>
                ) : null}
              </td>
              <td className="muted">{c.blocking ? tr('Yes', 'نعم') : '—'}</td>
              <td style={{ textAlign: 'end' }}>
                <span className={`badge with-dot ${STATE_CLASS[c.state] ?? ''}`}>{STATE_LABEL[c.state]?.() ?? c.state}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const loginLine = (logins: LoginCoverage[]) =>
  logins.length ? logins.map((l) => `${l.role} ${l.ok ? `✓ (${tr(plural(l.pages, 'page'), `${l.pages} صفحة`)})` : tr('✗ could not log in', '✗ تعذّر تسجيل الدخول')}`).join(' · ') : tr('Visitor only — no test login used', 'زائر فقط — دون أي حساب اختبار');

const accessLine = (a?: { bypassHeader: boolean; stagingPassword: boolean }) =>
  a && (a.bypassHeader || a.stagingPassword) ? [a.bypassHeader ? tr('firewall bypass header', 'ترويسة تجاوز جدار الحماية') : '', a.stagingPassword ? tr('staging password', 'كلمة مرور بيئة التجربة') : ''].filter(Boolean).join(' + ') : tr('Open site — nothing extra sent', 'موقع مفتوح — لم يُرسَل أي شيء إضافي');

function CoverageTab({ detail, onOpenPage }: { detail: ScanDetail; onOpenPage: (p: PageResult) => void }) {
  const s = detail.scan;
  const cov = (s.coverage ?? {}) as Record<string, unknown>;
  const facts = (cov['facts'] ?? {}) as Record<string, unknown>;
  const ssl = (facts['ssl'] ?? {}) as Record<string, unknown>;
  const notCovered = (cov['notCovered'] as string[] | undefined) ?? [];
  const conditions = cov['conditions'] as { pages: number; darkMode: boolean; slowLcp: number | null; saudi?: { lang: string; sameAsEnglish: boolean } } | undefined;
  const phone = cov['phone'] as PhoneCoverage | undefined;
  const embeds = cov['embeds'] as { videos: number; checked: number } | undefined;
  const timeZone = cov['timeZone'] as { pages: number; stamps: number; checked: number; visitor: string } | undefined;
  const privacy = cov['privacy'] as { trackers: string[]; cookies: string[]; banner: string | null; privacyLink: boolean } | undefined;
  const api = cov['api'] as ApiCoverage | undefined;
  const libraries = cov['libraries'] as { name: string; version: string; advisories: number }[] | undefined;
  return (
    <div className="stack" style={{ gap: 14 }}>
      <TestPlan cov={cov} journeys={detail.journeys} />
      <Places tables={(cov['places'] as PlacesCoverage[] | undefined) ?? []} />
      <AppMap states={(cov['appMap'] as AppState[] | undefined) ?? []} />
      <div className="two-col">
        <div className="panel panel-pad">
          <div className="kv">
            <div>{tr('Pages discovered', 'الصفحات المكتشفة')}</div>
            <div>{String(cov['pagesDiscovered'] ?? '—')}</div>
            <div>{tr('Pages tested', 'الصفحات المختبرة')}</div>
            <div>
              {tr(`${String(cov['pagesTested'] ?? '—')} (${String(cov['pagesFull'] ?? 0)} full, ${String(cov['pagesLight'] ?? 0)} light)`, `${String(cov['pagesTested'] ?? '—')} (${String(cov['pagesFull'] ?? 0)} كامل، ${String(cov['pagesLight'] ?? 0)} خفيف)`)}
            </div>
            <div>{tr('Page kinds', 'أنواع الصفحات')}</div>
            <div>{String(cov['templates'] ?? '—')}</div>
            <div>{tr('Controls clicked', 'العناصر التي نُقر عليها')}</div>
            <div>
              {String(cov['elementsTested'] ?? 0)} / {String(cov['elementsTotal'] ?? 0)}
            </div>
            <div>{tr('Owner-verified', 'ملكية موثّقة')}</div>
            <div>{cov['verified'] ? tr('Yes — active checks on', 'نعم — الفحوصات النشطة مفعّلة') : tr('No — passive checks only', 'لا — فحوصات سلبية فقط')}</div>
            <div>{tr('Logged in as', 'تسجيل الدخول بحساب')}</div>
            <div>{loginLine((cov['logins'] as LoginCoverage[] | undefined) ?? [])}</div>
            <div>{tr('Site access', 'الوصول إلى الموقع')}</div>
            <div>{accessLine(((cov['context'] ?? {}) as { siteAccess?: { bypassHeader: boolean; stagingPassword: boolean } }).siteAccess)}</div>
            <div>{tr('Site type', 'نوع الموقع')}</div>
            <div>{[siteKindText(s.profile), ...(s.profile?.frameworks ?? [])].filter(Boolean).join(' · ') || '—'}</div>
            <div>HTTPS</div>
            <div>{facts['https'] === undefined ? '—' : facts['https'] ? `${tr('Yes', 'نعم')}${ssl['daysLeft'] !== undefined ? tr(` · certificate expires in ${String(ssl['daysLeft'])} days`, ` · تنتهي الشهادة خلال ${String(ssl['daysLeft'])} يوم`) : ''}` : tr('No', 'لا')}</div>
            <div>{tr('robots.txt / sitemap', 'robots.txt / خريطة الموقع')}</div>
            <div>
              {facts['robotsFound'] ? 'robots ✓' : tr('no robots', 'لا يوجد robots')} · {facts['sitemapFound'] ? tr('sitemap ✓', 'خريطة الموقع ✓') : tr('no sitemap', 'لا توجد خريطة موقع')}
            </div>
            <div>{tr('AI search', 'البحث بالذكاء الاصطناعي')}</div>
            <div>
              {Array.isArray(facts['aiCrawlersBlocked']) && (facts['aiCrawlersBlocked'] as string[]).length ? tr(`blocks ${(facts['aiCrawlersBlocked'] as string[]).join(', ')}`, `يحجب ${(facts['aiCrawlersBlocked'] as string[]).join(', ')}`) : tr('no AI crawler blocked', 'لا يحجب أي زاحف ذكاء اصطناعي')} ·{' '}
              {facts['llmsTxt'] ? 'llms.txt ✓' : tr('no llms.txt', 'لا يوجد llms.txt')}
            </div>
            <div>{tr('Front-end libraries', 'مكتبات الواجهة')}</div>
            <div>
              {libraries === undefined
                ? '—'
                : libraries.length
                  ? libraries.map((l) => `\u2066${l.name} ${l.version}\u2069${l.advisories ? tr(` (${l.advisories} ${l.advisories === 1 ? 'advisory' : 'advisories'})`, ` (تنبيهات أمنية: ${l.advisories})`) : ''}`).join(' · ')
                  : tr('none recognised', 'لم تُعرف أي مكتبة')}
            </div>
            <div>{tr('Visitor settings', 'إعدادات الزائر')}</div>
            <div>
              {conditions
                ? `${conditions.darkMode ? tr('has a dark mode', 'يدعم الوضع الداكن') : tr('no dark mode', 'لا يدعم الوضع الداكن')} · ${tr('reduce motion checked', 'تم فحص تقليل الحركة')}${conditions.slowLcp !== null ? tr(` · phone on 4G: main content at ${(conditions.slowLcp / 1000).toFixed(1)} s`, ` · هاتف على شبكة 4G: يظهر المحتوى الرئيسي خلال ${(conditions.slowLcp / 1000).toFixed(1)} ث`) : ''}`
                : '—'}
            </div>
            <div>{tr('Phones, by touch', 'الهواتف، باللمس')}</div>
            <div>{phone ? phoneLine(phone) : '—'}</div>
            <div>{tr('Embedded videos', 'الفيديوهات المضمَّنة')}</div>
            <div>{embeds ? tr(`${plural(embeds.videos, 'YouTube / Vimeo video')} — ${embeds.checked} checked with the video service`, `${embeds.videos} فيديو YouTube / Vimeo — تحقّقت خدمة الفيديو من ${embeds.checked}`) : tr('none on the tested pages', 'لا يوجد في الصفحات المختبَرة')}</div>
            <div>{tr('Times shown', 'الأوقات المعروضة')}</div>
            <div>
              {timeZone
                ? tr(
                    `${plural(timeZone.checked, 'time')} compared with the page's own data, for a visitor in ${timeZone.visitor} (${plural(timeZone.pages, 'page')})`,
                    `قورن ${timeZone.checked} وقتاً ببيانات الصفحة نفسها، لزائر في ${timeZone.visitor} (${timeZone.pages} صفحة)`,
                  )
                : tr('no page with timestamps to compare', 'لا توجد صفحة فيها أوقات للمقارنة')}
            </div>
            <div>{tr('Visitor in Saudi Arabia', 'زائر من السعودية')}</div>
            <div>
              {conditions?.saudi
                ? conditions.saudi.sameAsEnglish
                  ? tr(`Arabic settings, Riyadh time: same page as with English settings${conditions.saudi.lang ? ` (lang="${conditions.saudi.lang}")` : ''}`, `إعدادات عربية بتوقيت الرياض: نفس الصفحة كما بالإعدادات الإنجليزية${conditions.saudi.lang ? ` (\u2066lang="${conditions.saudi.lang}"\u2069)` : ''}`)
                  : tr(`Arabic settings, Riyadh time: the site answers in another language (lang="${conditions.saudi.lang}")`, `إعدادات عربية بتوقيت الرياض: يجيب الموقع بلغة أخرى (\u2066lang="${conditions.saudi.lang}"\u2069)`)
                : '—'}
            </div>
            <div>{tr('Cookies and trackers', 'ملفات تعريف الارتباط وأدوات التتبع')}</div>
            <div>
              {privacy
                ? `${privacy.banner ? tr(`banner: ${privacy.banner}`, `شريط الموافقة: ${privacy.banner}`) : tr('no cookie banner', 'لا يوجد شريط موافقة على ملفات تعريف الارتباط')} · ${privacy.trackers.length ? tr(`before any choice: ${privacy.trackers.join(', ')}`, `قبل أي اختيار: ${privacy.trackers.join(', ')}`) : tr('no tracker before a choice', 'لا تتبع قبل الاختيار')}${privacy.privacyLink ? '' : tr(' · no privacy-policy link', ' · لا يوجد رابط لسياسة الخصوصية')}`
                : '—'}
            </div>
            <div>API</div>
            <div>{api ? tr(`${api.endpoints.length} endpoint(s), ${api.calls} call(s) seen`, `${api.endpoints.length} نقطة نهاية، ورُصد ${api.calls} استدعاء`) : '—'}</div>
          </div>
        </div>
        <div className="panel">
          <div className="panel-head">
            <span className="title">{tr('Not covered', 'لم يشمله الفحص')}</span>
          </div>
          <div className="list">
            {notCovered.map((n) => (
              <div key={n} className="item muted" style={{ alignItems: 'flex-start' }}>
                <AlertTriangle size={14} style={{ marginTop: 3, flex: 'none' }} color="var(--verdict-risks)" />
                <span dir="auto">{n}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
      <SiteMap pages={detail.pages} onOpen={onOpenPage} />
    </div>
  );
}

/** "menu opens on 3 pages · 2 sliders swiped · 5 forms: 1 with a problem · login works" — what the
 *  phone checks did, in one line. */
function phoneLine(p: PhoneCoverage): string {
  const parts: string[] = [];
  const menu = p.menu.filter((m) => m !== 'none');
  if (menu.length) {
    const bad = menu.filter((m) => m === 'problem').length;
    parts.push(bad ? tr(`menu: a problem on ${plural(bad, 'page')}`, `القائمة: مشكلة في ${bad} صفحة`) : tr(`menu reachable on ${plural(menu.length, 'page')}`, `القائمة متاحة في ${menu.length} صفحة`));
  }
  if (p.sliders.tested) parts.push(tr(`${plural(p.sliders.tested, 'slider')} swiped`, `سُحب ${p.sliders.tested} شريط عرض`));
  if (p.forms) parts.push(p.forms.problems ? tr(`${plural(p.forms.checked, 'form')}: ${p.forms.problems} with a problem`, `${p.forms.checked} نموذج: ${p.forms.problems} فيها مشكلة`) : tr(`${plural(p.forms.checked, 'form')} work`, `${p.forms.checked} نموذج تعمل`));
  if (p.flows) parts.push(tr(`${plural(p.flows.replayed, 'flow')} replayed${p.flows.failed ? `, ${p.flows.failed} stop` : ''}`, `أُعيد ${p.flows.replayed} مسار${p.flows.failed ? `، يتوقف ${p.flows.failed}` : ''}`));
  for (const l of p.logins ?? []) parts.push(l.ok ? tr(`login "${l.role}" works`, `الدخول بحساب "${l.role}" يعمل`) : tr(`login "${l.role}" fails`, `الدخول بحساب "${l.role}" يفشل`));
  return parts.join(' · ') || tr('nothing to try (no menu, sliders or forms)', 'لا شيء للتجربة (لا قائمة ولا أشرطة عرض ولا نماذج)');
}
