import { AlertTriangle, ArrowRight, Bell, Braces, Bug, Users, CheckCircle2, ClipboardCopy, Download, FileText, Layers, ListChecks, Lock, RefreshCcw, Search, Send, Share2, SquarePen, XCircle } from 'lucide-react';
import { ApiTab } from '../components/ApiTab.js';
import { LoadTab } from '../components/LoadTab.js';
import { formCounts, FormsTab } from '../components/FormsTab.js';
import { overallScore } from '@proov/core/score';
import { useCallback, useMemo, useState } from 'react';
import { TopBar } from '../App.js';
import { api, pageChange, PRESETS, TRACKER_NAME, type ApiCoverage, type ConcurrencyReport, type Finding, type FormsCoverage, type LoginCoverage, type PageResult, type ScanDetail, type ScanRequest, type Severity, type Tracker, type Verdict } from '../api.js';
import { MonitorDialog, ShareDialog } from '../components/Dialogs.js';
import { FindingDetail, HistorySquares, type VerdictUpdate } from '../components/FindingDetail.js';
import { IssueDrawer } from '../components/IssueDrawer.js';
import { TodoCards } from '../components/Todos.js';
import { Menu } from '../components/Menu.js';
import { PageDrawer } from '../components/PageDrawer.js';
import { CATEGORY_LABEL, duration, hostOf, plural, SEVERITY_LABEL, shortUrl, verdictHeadline } from '../format.js';
import { href, navigate } from '../router.js';
import { Bar, Empty, Grade, scoreColor, ScoreRing, SeverityBar, severityCounts, SeverityTag, Skeleton, Stat, useAsync, useCopy, usePoll, useToast, VerdictBadge } from '../ui.js';

const TABS = [
  { key: 'overview', label: 'Summary', icon: <Layers size={14} /> },
  { key: 'findings', label: 'Findings', icon: <Bug size={14} /> },
  { key: 'pages', label: 'Pages', icon: <FileText size={14} /> },
  { key: 'forms', label: 'Forms', icon: <SquarePen size={14} /> },
  { key: 'api', label: 'API', icon: <Braces size={14} /> },
  { key: 'load', label: 'Many users', icon: <Users size={14} /> },
  { key: 'checklist', label: 'Go-live checklist', icon: <ListChecks size={14} /> },
  { key: 'coverage', label: 'Coverage', icon: <Search size={14} /> },
];

export function ScanView({ id, tab }: { id: string; tab: string }) {
  const res = useAsync<ScanDetail>(() => api.scan(id), [id]);
  const s = res.data?.scan;
  const live = s?.status === 'queued' || s?.status === 'running';
  usePoll(res.reload, 1500, !!live);

  const crumbs = [{ label: 'Scans', href: '#/scans' }, { label: s ? shortUrl(s.target) : '…' }];
  if (res.error && !res.data) {
    return (
      <>
        <TopBar crumbs={crumbs} />
        <div className="content">
          <div className="panel">
            <Empty icon={<AlertTriangle size={18} />} title="Could not load this scan">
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
  { key: 'gatekeeper', label: 'Safety check', hint: 'safe and reachable' },
  { key: 'crawl', label: 'Find pages', hint: 'robots, sitemaps, links' },
  { key: 'site', label: 'Site checks', hint: 'TLS, headers, links' },
  { key: 'pages', label: 'Test pages', hint: 'real browser, 11 screens' },
  { key: 'verify', label: 'Verify', hint: 'group, reproduce, verdict' },
  { key: 'store', label: 'Save report', hint: 'screenshots + results' },
];
// "login" (logging in with the site's test accounts) runs between the site checks and the page tests.
const stepIndex = (stage?: string) =>
  stage === 'browser' || stage === 'light' ? 3 : stage === 'login' ? 2 : stage === 'queued' || !stage ? -1 : STEPS.findIndex((x) => x.key === stage);
const DEPTH: Record<string, string> = { full: 'full test', light: 'light check', html: 'HTML check' };

/** The same scan again: address, size, environment and the logged-in choice. */
function sameScanAgain(s: ScanDetail['scan']): ScanRequest {
  const o = (s.options ?? {}) as Record<string, unknown>;
  return {
    target: s.target,
    maxPages: Number(o['maxPages'] ?? PRESETS.standard.maxPages),
    maxFullPages: Number(o['maxFullPages'] ?? PRESETS.standard.maxFullPages),
    lightBrowser: o['lightBrowser'] !== false,
    envType: o['envType'] === 'test' ? 'test' : 'production',
    ...(o['logins'] === false ? { logins: false } : {}),
    ...(o['submitForms'] === true ? { submitForms: true } : {}),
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
  return (
    <>
      <div className="page-head">
        <div style={{ flex: '1 1 420px', minWidth: 0 }}>
          <div className="eyebrow lead">Scan in progress</div>
          <h1>{hostOf(s.target)}</h1>
          <div className="sub">You can leave this page — the scan keeps running and appears in Scans when it finishes.</div>
        </div>
        <div className="num" style={{ fontSize: 34, fontWeight: 700, letterSpacing: '-0.03em' }}>
          {p.percent ?? 0}%
        </div>
      </div>
      <div className="panel">
        <div className="panel-pad" style={{ paddingBottom: 14 }}>
          <div className="muted ellipsis" style={{ marginBottom: 10 }}>
            {s.status === 'queued' ? 'Waiting for a worker…' : p.message ?? 'Starting…'}
          </div>
          <Bar value={Math.max(2, p.percent ?? 0)} color="var(--info)" />
        </div>
        <div className="grid-cells" style={{ gridTemplateColumns: 'repeat(6, minmax(0,1fr))', borderTop: '1px solid var(--border)' }}>
          {STEPS.map((st, i) => {
            const state = i < cur ? 'done' : i === cur ? 'active' : 'todo';
            const hint = st.key === 'pages' && p.pagesTotal ? `${p.pagesDone ?? 0} of ${p.pagesTotal} pages` : st.key === 'crawl' && p.stage === 'crawl' && p.pagesDone ? `${p.pagesDone} found` : st.hint;
            return (
              <div key={st.key} className="stat" style={{ padding: '12px 14px', background: state === 'active' ? 'color-mix(in srgb, var(--info) 7%, var(--surface))' : undefined }}>
                <div className="row" style={{ gap: 7, fontWeight: 600, fontSize: 12.5, color: state === 'todo' ? 'var(--text-faint)' : 'var(--text)' }}>
                  {state === 'done' ? <CheckCircle2 size={14} color="var(--verdict-ready)" /> : state === 'active' ? <RefreshCcw size={13} className="spin" color="var(--info)" /> : <span className="dot not-tested" />}
                  {st.label}
                </div>
                <div className="faint" style={{ fontSize: 11.5, marginTop: 4 }}>
                  {hint}
                </div>
              </div>
            );
          })}
        </div>
        <div className="grid-cells cols-4" style={{ borderTop: '1px solid var(--border)' }}>
          <Stat label="Pages tested" value={p.pagesTotal ? `${p.pagesDone ?? 0}/${p.pagesTotal}` : '—'} />
          <Stat label="Testing now" value={p.active?.length ?? 0} hint="pages at the same time" />
          <Stat label="Raw results" value={p.issuesSoFar ?? '—'} hint="before grouping and verifying" />
          <Stat label="Elapsed" value={duration(s.startedAt, null)} />
        </div>
      </div>

      {pages.length || p.liveShot ? (
        <div className="live-grid" style={{ marginTop: 16 }}>
          <div className="panel">
            <div className="panel-head">
              <span className="title">Pages</span>
              <span className="faint" style={{ fontSize: 12 }}>
                {done} of {pages.length} done · grouped by kind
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
                        <span className="badge" style={{ fontSize: 10.5 }} title={`Tested logged in as "${pg.role}"`}>
                          <Lock size={10} /> {pg.role}
                        </span>
                      ) : null}
                      {pg.full ? <span className="badge" style={{ fontSize: 10.5 }}>full</span> : null}
                      <span className="faint num" style={{ fontSize: 12, minWidth: 64, textAlign: 'end' }}>
                        {pg.state === 'testing' ? 'testing…' : pg.state === 'queued' ? 'queued' : pg.state === 'error' ? 'untestable' : pg.issues ? plural(pg.issues, 'result') : 'clean'}
                      </span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
          <div className="panel">
            <div className="panel-head">
              <span className="live-badge">Live</span>
              <span className="faint ellipsis" style={{ fontSize: 12 }}>
                {p.recent?.[0] ? shortUrl(p.recent[0].url) : 'waiting for the first page'}
              </span>
            </div>
            <div style={{ padding: 14 }}>
              {p.liveShot ? (
                <div className="shot-frame">
                  <img src={p.liveShot} alt="The page tested most recently" />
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
  const step = m ? STEPS[stepIndex(m[1])]?.label ?? m[1] : null;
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
          <h1>{hostOf(s.target)}</h1>
        </div>
      </div>
      <div className="panel panel-pad" style={{ borderColor: 'color-mix(in srgb, var(--verdict-not-ready) 40%, var(--border))' }}>
        <div style={{ fontWeight: 600, color: 'var(--verdict-not-ready)' }}>{step ? `The scan stopped during “${step}”` : 'The scan could not run'}</div>
        <div className="muted" style={{ marginTop: 6 }}>
          {m ? m[2] : s.error}
        </div>
        <div className="faint" style={{ marginTop: 10, fontSize: 12.5 }}>
          A failed scan is never charged. Network or storage hiccups usually pass — run it again.
        </div>
        <div className="row" style={{ marginTop: 14 }}>
          <button className="btn primary sm" onClick={() => void rerun()}>
            <RefreshCcw size={13} /> Run again
          </button>
          <a className="btn sm" href="#/scans">
            All scans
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
  const [dialog, setDialog] = useState<'share' | 'monitor' | null>(null);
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

  const sendAll = async (t: Tracker) => {
    try {
      const r = await api.sendOpenBugs(s.id);
      const made = r.sent.length;
      if (made) setFindings((await api.scan(s.id)).findings);
      toast(
        r.error
          ? `${TRACKER_NAME[t.kind]}: ${r.error}${made ? ` (${made} sent before it stopped)` : ''}`
          : `${made ? `${plural(made, 'issue')} created in ${t.label}` : 'Nothing new to send'}${r.alreadySent ? ` · ${r.alreadySent} already had one` : ''}`,
        !!r.error,
      );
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
          <div className="eyebrow">{[s.profile?.platform, ...(s.profile?.profiles ?? [])].filter(Boolean).join(' · ') || 'Website'} · {new Date(s.finishedAt ?? s.createdAt).toLocaleString()}</div>
          <h1>{hostOf(s.target)}</h1>
          <div className="row wrap" style={{ gap: 10, marginTop: 10 }}>
            <VerdictBadge value={verdict.verdict} large />
            <span style={{ fontSize: 15, fontWeight: 500 }}>{headline}</span>
          </div>
        </div>
        <div className="row" style={{ gap: 16 }}>
          <ScoreRing score={score} />
          <div className="stack" style={{ gap: 6 }}>
            <div className="eyebrow">Score</div>
            <Grade score={score} large />
          </div>
        </div>
      </div>

      <div className="row wrap" style={{ gap: 6, marginBottom: 14 }}>
        <button className="btn sm" onClick={() => void rerun()}>
          <RefreshCcw size={13} /> Run again
        </button>
        <Menu
          label="Reports"
          icon={<FileText size={14} />}
          items={[
            { label: 'Developer report', hint: 'English · HTML', href: rep('developer', 'en') },
            { label: 'تقرير المطوّر', hint: 'Arabic · HTML', href: rep('developer', 'ar') },
            { label: 'Owner summary', hint: 'English · business language', href: rep('owner', 'en') },
            { label: 'ملخّص المالك', hint: 'Arabic · business language', href: rep('owner', 'ar') },
            { label: 'Developer report (PDF)', href: rep('developer', 'en', true) },
            { label: 'ملخّص المالك (PDF)', href: rep('owner', 'ar', true) },
          ]}
        />
        <Menu
          label="Export"
          icon={<Download size={14} />}
          items={[
            { label: 'Copy all fix prompts', hint: 'for Cursor / Claude Code / Copilot', icon: <ClipboardCopy size={13} />, onClick: () => void copy('Fix prompts', api.allFixPrompts(s.id)) },
            { label: 'Fix prompts (.md)', href: `/api/scans/${s.id}/fix-prompts.md` },
            ...(detail.tracker
              ? [
                  {
                    label: `Send open bugs to ${TRACKER_NAME[detail.tracker.kind]}`,
                    hint: detail.tracker.label,
                    icon: <Send size={13} />,
                    onClick: () => void sendAll(detail.tracker!),
                  },
                ]
              : []),
            { label: 'Findings (CSV)', hint: 'Excel, Sheets, CSV import in Jira / Linear', href: `/api/scans/${s.id}/findings.csv` },
            { label: 'Findings (JSON)', href: `/api/scans/${s.id}/export.json` },
            { label: 'JUnit XML', hint: 'CI test report', href: `/api/scans/${s.id}/junit.xml` },
            { label: 'Evidence bundle (.zip)', hint: 'reports + screenshots + SHA-256 manifest', href: `/api/scans/${s.id}/evidence.zip` },
            { label: 'Playwright tests (.zip)', hint: 'a test per page + a regression test per bug, for your repo', href: `/api/scans/${s.id}/playwright.zip` },
          ]}
        />
        <button className="btn sm" onClick={() => setDialog('share')}>
          <Share2 size={14} /> Share
        </button>
        <button className="btn sm" onClick={() => setDialog('monitor')}>
          <Bell size={14} /> Monitor
        </button>
      </div>

      <div className="panel">
        <div className="kpi">
          {/* Four severity counts need two columns of the strip. */}
          <div style={{ gridColumn: 'span 2' }}>
            <div className="k">Bugs</div>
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
            <div className="k">Needs review</div>
            <div className="val num">{review.length}</div>
          </div>
          <div>
            <div className="k">Pages</div>
            <div className="val num">
              {pagesTested}
              <span className="faint"> / {String(cov['pagesDiscovered'] ?? pagesTested)}</span>
            </div>
          </div>
          <div>
            <div className="k">Since last scan</div>
            <div className="val">
              {detail.fixed.length} fixed · {findings.filter((f) => f.historyStatus === 'new' && (f.type ?? 'bug') === 'bug').length} new
            </div>
          </div>
          <div>
            <div className="k">Duration</div>
            <div className="val num">{duration(s.startedAt, s.finishedAt)}</div>
          </div>
          <div>
            <div className="k">{browsers.length > 1 ? 'Browsers' : 'Browser'}</div>
            <div className="val ellipsis" title={(ctx.engines ?? [ctx.engine ?? '']).join(' · ')}>
              {browsers.join(' · ')}
            </div>
          </div>
          <div>
            <div className="k">Screens · languages</div>
            <div className="val">
              {ctx.screens?.length ?? 3} · {(ctx.locales ?? s.profile?.locales ?? []).join(', ') || '—'}
            </div>
          </div>
          <div>
            <div className="k">Last 5 scans</div>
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
            {t.label}
            {tabCount[t.key] !== undefined ? <span className="n">{tabCount[t.key]}</span> : null}
          </a>
        ))}
      </nav>

      {activeTab === 'findings' ? (
        <FindingsTab findings={findings} pages={detail.pages} onChanged={onChanged} onOpenDrawer={setOpenFinding} tracker={detail.tracker} />
      ) : activeTab === 'pages' ? (
        <PagesTab pages={detail.pages} onOpen={setOpenPage} />
      ) : activeTab === 'forms' ? (
        <FormsTab forms={cov['forms'] as FormsCoverage | undefined} scanId={s.id} />
      ) : activeTab === 'api' ? (
        <ApiTab api={cov['api'] as ApiCoverage | undefined} />
      ) : activeTab === 'load' ? (
        <LoadTab report={cov['concurrency'] as ConcurrencyReport | undefined} />
      ) : activeTab === 'checklist' ? (
        <ChecklistTab detail={detail} />
      ) : activeTab === 'coverage' ? (
        <CoverageTab detail={detail} />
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
      {view}
    </>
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
        <div className="panel">
          <div className="panel-head">
            <VerdictBadge value={verdict.verdict} />
            <span className="title">Why this verdict</span>
            <span className="sp" />
            <a className="btn ghost sm" href={href({ name: 'scan', id: s.id, tab: 'checklist' })}>
              Go-live checklist <ArrowRight size={13} />
            </a>
          </div>
          <div className="list">
            {verdict.reasons.length ? (
              verdict.reasons.map((r) => (
                <div key={r} className="item muted">
                  <AlertTriangle size={14} color={verdict.verdict === 'not-ready' ? 'var(--verdict-not-ready)' : 'var(--verdict-risks)'} style={{ flex: 'none' }} />
                  {r}
                </div>
              ))
            ) : (
              <div className="item muted">
                <CheckCircle2 size={14} color="var(--verdict-ready)" /> Every blocking check passed and no open bug blocks going live.
              </div>
            )}
          </div>
        </div>

        <div className="panel">
          <div className="panel-head">
            <span className="title">Fix first</span>
            <span className="faint" style={{ fontSize: 12 }}>
              blocker and critical bugs
            </span>
            <span className="sp" />
            <a className="btn ghost sm" href={toFindings}>
              All {open.length} bugs <ArrowRight size={13} />
            </a>
          </div>
          <div className="list">
            {(urgent.length ? urgent : open.slice(0, 5)).slice(0, 6).map((f) => (
              <IssueRow key={f.id} f={f} onOpen={() => (window.location.hash = `${toFindings}?f=${f.id}`)} />
            ))}
            {!open.length ? (
              <Empty icon={<CheckCircle2 size={18} />} title="No open bugs">
                Nothing verified needs fixing right now.
              </Empty>
            ) : null}
          </div>
        </div>

        {review.length ? (
          <div className="panel" style={{ borderColor: 'color-mix(in srgb, var(--verdict-risks) 30%, var(--border))' }}>
            <div className="panel-head">
              <span className="title" style={{ color: 'var(--verdict-risks)' }}>
                Needs review · {review.length}
              </span>
              <span className="faint" style={{ fontSize: 12 }}>
                not proven — a person should look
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
        <ChangedPanel pages={detail.pages} scanId={s.id} />
        <FormsPanel forms={cov['forms'] as FormsCoverage | undefined} scanId={s.id} />
        <div className="panel">
          <div className="panel-head">
            <span className="title">Score by area</span>
          </div>
          <div className="list">
            {scores.map(([area, v]) => (
              <div key={area} className="item">
                <span style={{ flex: 1 }}>{area}</span>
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
              <span className="title">Fixed since the last scan · {detail.fixed.length}</span>
            </div>
            <div className="list">
              {detail.fixed.slice(0, 6).map((f) => (
                <div key={f.title} className="item">
                  <CheckCircle2 size={14} color="var(--verdict-ready)" style={{ flex: 'none' }} />
                  <span className="muted ellipsis">{f.title}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
        {notCovered.length ? (
          <div className="panel">
            <div className="panel-head">
              <span className="title">Not covered</span>
            </div>
            <div className="list">
              {notCovered.map((n) => (
                <div key={n} className="item faint" style={{ alignItems: 'flex-start', fontSize: 13 }}>
                  {n}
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
        <span className="title">Forms</span>
        <span className="sp" />
        <a className="btn ghost sm" href={href({ name: 'scan', id: scanId, tab: 'forms' })}>
          All cases <ArrowRight size={13} />
        </a>
      </div>
      <div className="list">
        <div className="item muted">
          {plural(forms.tested, 'form')} tested with {plural(n.cases, 'case')} — {n.bugs ? <b style={{ color: 'var(--verdict-not-ready)' }}>{plural(n.bugs, 'problem')}</b> : 'no problems'}
          {n.review ? `, ${n.review} to review` : ''}.
        </div>
        <div className="item faint" style={{ fontSize: 12.5 }}>
          {forms.submitted ? `${plural(forms.created, 'test record')} created on the site.` : 'Sending was off: nothing reached the site.'}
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
        <span className="title">Looks different since the last scan</span>
        <span className="sp" />
        <a className="btn ghost sm" href={href({ name: 'scan', id: scanId, tab: 'pages' })}>
          Pages <ArrowRight size={13} />
        </a>
      </div>
      <div className="list">
        {changed.length ? (
          changed.slice(0, 6).map((p) => (
            <div key={`${p.role ?? ''}|${p.url}`} className="item">
              <span className="ellipsis muted" style={{ flex: 1 }}>
                {p.title || shortUrl(p.url)}
              </span>
              <span className="num" style={{ color: (pageChange(p) ?? 0) >= 10 ? 'var(--verdict-risks)' : 'inherit' }}>
                {pageChange(p)}%
              </span>
            </div>
          ))
        ) : (
          <div className="item faint">All {plural(compared.length, 'page')} look the same as last time.</div>
        )}
      </div>
    </div>
  );
}

/** How logging in with each saved test account went. */
function LoginsPanel({ logins }: { logins: LoginCoverage[] }) {
  return (
    <div className="panel">
      <div className="panel-head">
        <Lock size={14} />
        <span className="title">Logged-in testing</span>
        <span className="sp" />
        <a className="btn ghost sm" href="#/sites">
          Test logins <ArrowRight size={13} />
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
                  {l.ok ? `— ${plural(l.pages, 'page')} only this account sees${l.relogins ? ` · the site ended the session ${l.relogins}×, Proov logged in again` : ''}` : '— could not log in'}
                </span>
              </div>
              {!l.ok ? (
                <div className="faint" style={{ fontSize: 12.5 }}>
                  {l.message}
                </div>
              ) : l.skippedLinks ? (
                <div className="faint" style={{ fontSize: 12.5 }}>
                  {plural(l.skippedLinks, 'link')} not opened (log out, cancel, delete…)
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
          <span className="ellipsis" style={{ fontWeight: 500 }}>
            {f.title}
          </span>
          {f.historyStatus === 'new' ? <span className="badge tag-new">new</span> : null}
          {f.historyStatus === 'regressed' ? <span className="badge tag-regressed">came back</span> : null}
        </div>
        <div className="faint ellipsis" style={{ fontSize: 12, marginTop: 2 }}>
          {CATEGORY_LABEL[f.category] ?? f.category} · {shortUrl(f.url)}
          {f.affectedPages && f.affectedPages > 1 ? ` · ${f.affectedPages} pages` : ''}
          {f.customerStatus && f.customerStatus !== 'open' ? ` · ${f.customerStatus}` : ''}
        </div>
      </div>
    </button>
  );
}

const TYPES = [
  { key: 'bug', label: 'Bugs' },
  { key: 'needs-review', label: 'Needs review' },
  { key: 'notes', label: 'Notes' },
  { key: 'closed', label: 'Accepted' },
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
  const shown = findings.filter((f) => typeOf(f) === type && (!sev || f.severity === sev) && (!q || `${f.title} ${f.url}`.toLowerCase().includes(q.toLowerCase())));
  const [selId, setSelId] = useState<string | null>(pre?.id ?? shown[0]?.id ?? null);
  const sel = findings.find((f) => f.id === selId) ?? shown[0];
  const narrow = typeof window !== 'undefined' && window.matchMedia('(max-width: 1000px)').matches;

  return (
    <div className="split">
      <div className="left">
        <div style={{ padding: 12, borderBottom: '1px solid var(--border)' }} className="stack">
          <div className="seg" style={{ alignSelf: 'flex-start' }}>
            {TYPES.map((t) => (
              <button key={t.key} className={type === t.key ? 'on' : ''} onClick={() => setType(t.key)}>
                {t.label} <span className="faint">{findings.filter((f) => typeOf(f) === t.key).length}</span>
              </button>
            ))}
          </div>
          <div className="row" style={{ gap: 4 }}>
            {(['', 'S1', 'S2', 'S3', 'S4'] as const).map((k) => (
              <button key={k || 'all'} className={`chip${sev === k ? ' on' : ''}`} style={{ padding: '2px 9px' }} onClick={() => setSev(k)} title={k ? SEVERITY_LABEL[k] : 'All'}>
                {k || 'All'}
              </button>
            ))}
            <input className="input" style={{ flex: 1, padding: '4px 9px', fontSize: 12.5 }} placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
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
          {!shown.length ? <Empty icon={<CheckCircle2 size={18} />} title="Nothing here" /> : null}
        </div>
      </div>
      <div className="right">{sel && typeOf(sel) === type ? <FindingDetail key={sel.id} finding={sel} pages={pages} onChanged={onChanged} tracker={tracker} /> : <Empty icon={<Bug size={18} />} title="Select a finding" />}</div>
    </div>
  );
}

function PagesTab({ pages, onOpen }: { pages: PageResult[]; onOpen: (p: PageResult) => void }) {
  const [filter, setFilter] = useState<'all' | 'issues' | 'pass' | 'not-tested' | 'logged-in'>('all');
  const sorted = [...pages]
    .filter((p) => filter === 'all' || (filter === 'logged-in' ? !!p.role : p.status === filter))
    .sort((a, b) => b.findings - a.findings);
  const loggedIn = pages.filter((p) => p.role).length;
  return (
    <>
      <div className="row wrap" style={{ marginBottom: 14 }}>
        {(['all', 'issues', 'pass', 'not-tested'] as const).map((k) => (
          <button key={k} className={`chip${filter === k ? ' on' : ''}`} onClick={() => setFilter(k)}>
            {{ all: 'All pages', issues: 'With issues', pass: 'Clean', 'not-tested': 'Not tested' }[k]} <span className="faint">{k === 'all' ? pages.length : pages.filter((p) => p.status === k).length}</span>
          </button>
        ))}
        {loggedIn ? (
          <button className={`chip${filter === 'logged-in' ? ' on' : ''}`} onClick={() => setFilter('logged-in')}>
            <Lock size={11} /> Logged in <span className="faint">{loggedIn}</span>
          </button>
        ) : null}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 12 }}>
        {sorted.map((p) => {
          const shot = p.shots.find((x) => x.viewport === 'desktop') ?? p.shots[0];
          const screens = p.screens ?? [];
          const fits = screens.filter((x) => x.ok).length;
          return (
            <button key={`${p.role ?? ''}|${p.url}`} className="panel" style={{ textAlign: 'start', padding: 0, cursor: 'pointer' }} onClick={() => onOpen(p)}>
              <div style={{ height: 150, overflow: 'hidden', background: 'var(--raised)', borderBottom: '1px solid var(--border)' }}>
                {shot ? <img src={shot.src} alt="" loading="lazy" style={{ width: '100%', display: 'block' }} /> : <div className="empty faint" style={{ padding: 50 }}>{p.notTestedReason ?? 'No screenshot'}</div>}
              </div>
              <div style={{ padding: '10px 12px' }}>
                <div className="row" style={{ gap: 8 }}>
                  <span className={`dot ${p.status}`} />
                  <span className="ellipsis" style={{ fontWeight: 500 }}>
                    {p.title || shortUrl(p.url)}
                  </span>
                </div>
                <div className="faint ellipsis" style={{ fontSize: 12, marginTop: 3 }}>
                  {shortUrl(p.url)}
                </div>
                <div className="row wrap" style={{ marginTop: 8, fontSize: 12, gap: 6 }}>
                  <span className="badge">{p.depth === 'full' ? 'full test' : 'light'}</span>
                  {p.role ? (
                    <span className="badge" title={`Tested logged in as "${p.role}"`}>
                      <Lock size={10} /> {p.role}
                    </span>
                  ) : null}
                  {(pageChange(p) ?? 0) >= 1 ? (
                    <span className={`badge${(pageChange(p) ?? 0) >= 10 ? ' v-ready-with-risks' : ''}`} title="Share of the page that looks different since the last scan">
                      changed {pageChange(p)}%
                    </span>
                  ) : null}
                  {screens.length ? <span className={`badge ${fits === screens.length ? 'v-ready' : 'v-not-ready'}`}>{fits}/{screens.length} screens</span> : null}
                  <span className="sp" />
                  <span className={`nowrap${p.findings ? '' : ' faint'}`}>{plural(p.findings, 'issue')}</span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </>
  );
}

const STATE_LABEL: Record<string, string> = { passed: 'Passed', failed: 'Failed', 'not-testable': 'Not tested', 'not-applicable': 'N/A' };
const STATE_CLASS: Record<string, string> = { passed: 'v-ready', failed: 'v-not-ready', 'not-testable': 'v-ready-with-risks', 'not-applicable': 'v-failed' };

function ChecklistTab({ detail }: { detail: ScanDetail }) {
  const rows = detail.scan.checklist ?? [];
  return (
    <div className="panel">
      <table className="table">
        <thead>
          <tr>
            <th>Check</th>
            <th>Blocks go-live</th>
            <th style={{ textAlign: 'end' }}>Result</th>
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
              <td className="muted">{c.blocking ? 'Yes' : '—'}</td>
              <td style={{ textAlign: 'end' }}>
                <span className={`badge with-dot ${STATE_CLASS[c.state] ?? ''}`}>{STATE_LABEL[c.state] ?? c.state}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const loginLine = (logins: LoginCoverage[]) =>
  logins.length ? logins.map((l) => `${l.role} ${l.ok ? `✓ (${plural(l.pages, 'page')})` : '✗ could not log in'}`).join(' · ') : 'Visitor only — no test login used';

const accessLine = (a?: { bypassHeader: boolean; stagingPassword: boolean }) =>
  a && (a.bypassHeader || a.stagingPassword) ? [a.bypassHeader ? 'firewall bypass header' : '', a.stagingPassword ? 'staging password' : ''].filter(Boolean).join(' + ') : 'Open site — nothing extra sent';

function CoverageTab({ detail }: { detail: ScanDetail }) {
  const s = detail.scan;
  const cov = (s.coverage ?? {}) as Record<string, unknown>;
  const facts = (cov['facts'] ?? {}) as Record<string, unknown>;
  const ssl = (facts['ssl'] ?? {}) as Record<string, unknown>;
  const notCovered = (cov['notCovered'] as string[] | undefined) ?? [];
  return (
    <div className="two-col">
      <div className="panel panel-pad">
        <div className="kv">
          <div>Pages discovered</div>
          <div>{String(cov['pagesDiscovered'] ?? '—')}</div>
          <div>Pages tested</div>
          <div>
            {String(cov['pagesTested'] ?? '—')} ({String(cov['pagesFull'] ?? 0)} full, {String(cov['pagesLight'] ?? 0)} light)
          </div>
          <div>Page kinds</div>
          <div>{String(cov['templates'] ?? '—')}</div>
          <div>Controls clicked</div>
          <div>
            {String(cov['elementsTested'] ?? 0)} / {String(cov['elementsTotal'] ?? 0)}
          </div>
          <div>Owner-verified</div>
          <div>{cov['verified'] ? 'Yes — active checks on' : 'No — passive checks only'}</div>
          <div>Logged in as</div>
          <div>{loginLine((cov['logins'] as LoginCoverage[] | undefined) ?? [])}</div>
          <div>Site access</div>
          <div>{accessLine(((cov['context'] ?? {}) as { siteAccess?: { bypassHeader: boolean; stagingPassword: boolean } }).siteAccess)}</div>
          <div>Site type</div>
          <div>{[s.profile?.platform, ...(s.profile?.profiles ?? []), ...(s.profile?.frameworks ?? [])].filter(Boolean).join(' · ') || '—'}</div>
          <div>HTTPS</div>
          <div>{facts['https'] === undefined ? '—' : facts['https'] ? `Yes${ssl['daysLeft'] !== undefined ? ` · certificate expires in ${String(ssl['daysLeft'])} days` : ''}` : 'No'}</div>
          <div>robots.txt / sitemap</div>
          <div>
            {facts['robotsFound'] ? 'robots ✓' : 'no robots'} · {facts['sitemapFound'] ? 'sitemap ✓' : 'no sitemap'}
          </div>
        </div>
      </div>
      <div className="panel">
        <div className="panel-head">
          <span className="title">Not covered</span>
        </div>
        <div className="list">
          {notCovered.map((n) => (
            <div key={n} className="item muted" style={{ alignItems: 'flex-start' }}>
              <AlertTriangle size={14} style={{ marginTop: 3, flex: 'none' }} color="var(--verdict-risks)" />
              <span>{n}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
