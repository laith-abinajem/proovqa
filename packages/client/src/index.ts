// Zero-dependency client for the Proov API — shared by the CI command (apps/cli) and the MCP
// server for coding agents (apps/mcp). Uses the global fetch (Node 18+).

export type Severity = 'S1' | 'S2' | 'S3' | 'S4';

export interface ScanSummary {
  id: string;
  status: 'queued' | 'running' | 'partial' | 'done' | 'failed';
  verdict: 'ready' | 'ready-with-risks' | 'not-ready' | null;
  verdictReasons: string[] | null;
  target: string | null;
  error: string | null;
  progress: { stage?: string; percent?: number; message?: string } | null;
  scores: Record<string, number | null> | null;
  coverage: Record<string, unknown> | null;
  /** How the scan was asked for (size, "This page", environment …), when the API sends it. */
  options?: Record<string, unknown> | null;
}

export interface FindingSummary {
  id: string;
  ruleId?: string;
  type?: 'bug' | 'observation' | 'suggestion' | 'needs-review';
  severity: Severity;
  category: string;
  title: string;
  url: string;
  fixHint: string;
  customerStatus?: string;
  historyStatus?: string;
  affectedPages?: number;
  /** Evidence (the scan detail carries it): what Proov saw, the steps, how often it was
   *  reproduced, and paths of its picture, video and Playwright trace. */
  actual?: string;
  steps?: string[];
  reproductions?: number;
  deterministic?: boolean;
  shotSrc?: string | null;
  videoSrc?: string | null;
  traceSrc?: string | null;
  issue?: { tracker: string; key: string; url: string };
}

/** A change to test with a scan: what it is meant to do, the ticket, and the git diff. */
export interface ChangeInput {
  summary?: string;
  /** A ticket key or link, read from the site's connected tracker. */
  ticket?: string;
  /** Texts that may name the ticket: branch, pull-request title and body, commit subjects. */
  refTexts?: string[];
  pages?: string[];
  files?: { path: string; status?: string; additions?: number; deletions?: number; patch?: string }[];
  /** What else uses the code the change touched, found in the repository. */
  impact?: { symbol: string; changedIn: string; usedIn: string[]; total?: number }[];
  /** Endpoints the changed or affected code declares, as "GET /api/invoices/:id". */
  routes?: string[];
  branch?: string;
  commit?: string;
  title?: string;
}

/** How each check of a tested change went (scan.coverage.change). */
export interface ChangeOutcome {
  ticket?: { key: string; title: string; url?: string };
  title?: string;
  branch?: string;
  files?: string[];
  notes?: string[];
  results?: { name: string; verify: string; outcome: 'passed' | 'failed' | 'not-verified'; reason?: string }[];
}

export interface ScanDetail {
  scan: ScanSummary;
  findings: FindingSummary[];
  pages: { url: string; status: string; depth: string; findings: number }[];
}

/** Effort presets — the same numbers the dashboard offers. Deep also checks the key pages in
 *  Safari's engine (WebKit, as an iPhone) and Firefox. */
export const PRESETS = {
  page: { maxPages: 1, maxFullPages: 2, lightBrowser: false, engines: [], onlyPage: true },
  quick: { maxPages: 10, maxFullPages: 3, lightBrowser: false, engines: [] },
  standard: { maxPages: 40, maxFullPages: 10, lightBrowser: true, engines: [] },
  deep: { maxPages: 150, maxFullPages: 30, lightBrowser: true, engines: ['webkit', 'firefox'] },
} as const;
export type Preset = keyof typeof PRESETS;

/** A replay of a recorded flow. */
export interface FlowRunSummary {
  outcome: 'passed' | 'failed' | 'stopped';
  at?: number;
  message?: string;
  steps: { step: string; ok: boolean; note?: string }[];
  ranAt: string;
}

/** A journey recorded in Proov (Sites → Flows). */
export interface FlowSummary {
  id: string;
  name: string;
  role?: string;
  startUrl: string;
  steps: unknown[];
  lastResult: FlowRunSummary | null;
}

/** A scheduled scan that alerts only when something changes. */
export interface MonitorSummary {
  id: string;
  target: string;
  intervalHours: number;
  enabled: boolean;
  onlyChanges: boolean;
  notifyEmail: string | null;
  nextRunAt: string | null;
  lastScan: { id: string; status: string; verdict: string | null; finishedAt: string | null } | null;
}

export class ProovApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export class ProovClient {
  private readonly base: string;
  constructor(
    baseUrl: string,
    private readonly fetchImpl: typeof fetch = fetch,
    /** An API key from Integrations → API keys (PROOV_API_KEY); sent as a Bearer token. */
    private readonly apiKey?: string,
  ) {
    this.base = baseUrl.replace(/\/+$/, '');
  }

  private async req(path: string, init: RequestInit = {}): Promise<Response> {
    const res = await this.fetchImpl(this.base + path, {
      ...init,
      headers: {
        ...(init.body ? { 'content-type': 'application/json' } : {}),
        ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}),
        ...(init.headers as Record<string, string> | undefined),
      },
    });
    if (!res.ok) {
      const body = await res.text();
      let msg = body;
      try {
        msg = (JSON.parse(body) as { error?: string }).error ?? body;
      } catch {
        /* plain-text error body */
      }
      if (res.status === 401) msg = this.apiKey ? 'this API key is unknown or was revoked — make a new one in Integrations → API keys' : 'set PROOV_API_KEY to an API key from Integrations → API keys';
      throw new ProovApiError(`${init.method ?? 'GET'} ${path} → ${res.status}: ${msg.slice(0, 300)}`, res.status);
    }
    return res;
  }

  async startScan(target: string, opts: { preset?: Preset; maxPages?: number; maxFullPages?: number; envType?: 'production' | 'test'; change?: ChangeInput } = {}): Promise<string> {
    const p = PRESETS[opts.preset ?? 'standard'];
    const body = {
      target,
      maxPages: opts.maxPages ?? p.maxPages,
      maxFullPages: opts.maxFullPages ?? p.maxFullPages,
      lightBrowser: p.lightBrowser,
      engines: p.engines,
      ...('onlyPage' in p ? { onlyPage: true } : {}),
      ...(opts.envType ? { envType: opts.envType } : {}),
      ...(opts.change ? { change: opts.change } : {}),
    };
    const r = (await (await this.req('/api/scans', { method: 'POST', body: JSON.stringify(body) })).json()) as { scanId: string };
    return r.scanId;
  }

  async getScan(id: string): Promise<ScanDetail> {
    return (await (await this.req(`/api/scans/${encodeURIComponent(id)}`)).json()) as ScanDetail;
  }

  /** Poll until the scan is done or failed. Throws on timeout. */
  async waitForScan(id: string, opts: { timeoutMs?: number; pollMs?: number; onProgress?: (s: ScanSummary) => void } = {}): Promise<ScanDetail> {
    const deadline = Date.now() + (opts.timeoutMs ?? 30 * 60_000);
    for (;;) {
      const d = await this.getScan(id);
      opts.onProgress?.(d.scan);
      if (d.scan.status === 'done' || d.scan.status === 'failed') return d;
      if (Date.now() > deadline) throw new ProovApiError(`scan ${id} did not finish in time (last: ${d.scan.progress?.message ?? d.scan.status})`, 408);
      await new Promise((r) => setTimeout(r, opts.pollMs ?? 5000));
    }
  }

  async text(path: string): Promise<string> {
    return (await this.req(path)).text();
  }

  /** The full address of an API path (evidence links are paths). */
  href(path: string): string {
    return path.startsWith('/') ? this.base + path : path;
  }

  /** A file the API serves (a screenshot of the evidence), with its media type. */
  async bytes(path: string): Promise<{ data: Uint8Array; type: string }> {
    const res = await this.req(path);
    return { data: new Uint8Array(await res.arrayBuffer()), type: res.headers.get('content-type') ?? 'application/octet-stream' };
  }

  /** Open an issue for a finding in the site's tracker; a finding sent before is not sent again. */

  async fixPrompt(findingId: string): Promise<string> {
    return this.text(`/api/findings/${encodeURIComponent(findingId)}/fix-prompt`);
  }

  async listMonitors(): Promise<MonitorSummary[]> {
    return (await (await this.req('/api/monitors')).json()) as MonitorSummary[];
  }

  async createMonitor(target: string, opts: { intervalHours?: number; notifyEmail?: string; onlyChanges?: boolean } = {}): Promise<MonitorSummary> {
    return (await (await this.req('/api/monitors', { method: 'POST', body: JSON.stringify({ target, ...opts }) })).json()) as MonitorSummary;
  }

  async setMonitorEnabled(id: string, enabled: boolean): Promise<MonitorSummary> {
    return (await (await this.req(`/api/monitors/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ enabled }) })).json()) as MonitorSummary;
  }

  /** Run a monitor's scan now; returns the new scan id (null when none could be queued). */
  async runMonitor(id: string): Promise<string | null> {
    return ((await (await this.req(`/api/monitors/${encodeURIComponent(id)}/run`, { method: 'POST' })).json()) as { scanId: string | null }).scanId;
  }

  /** Recorded flows of the site at `url` (same origin) with their last replay. */
  async listFlows(url: string): Promise<FlowSummary[]> {
    const origin = new URL(url).origin;
    const projects = (await (await this.req('/api/projects')).json()) as { id: string; origin: string | null }[];
    const p = projects.find((x) => !!x.origin && /^https?:/.test(x.origin) && new URL(x.origin).origin === origin);
    return p ? ((await (await this.req(`/api/projects/${p.id}/flows`)).json()) as FlowSummary[]) : [];
  }

  /** Replay one flow now (it writes nothing). */
  async runFlow(id: string): Promise<FlowRunSummary> {
    return (await (await this.req(`/api/flows/${encodeURIComponent(id)}/run`, { method: 'POST' })).json()) as FlowRunSummary;
  }

  async listScans(): Promise<ScanSummary[]> {
    return (await (await this.req('/api/scans')).json()) as ScanSummary[];
  }

  async preview(target: string, preset: Preset = 'standard'): Promise<unknown> {
    const p = PRESETS[preset];
    return (await this.req('/api/preview', { method: 'POST', body: JSON.stringify({ target, ...p }) })).json();
  }
}

const SEV_RANK: Record<Severity, number> = { S1: 1, S2: 2, S3: 3, S4: 4 };
export type FailOn = Severity | 'not-ready' | 'never';

const openBugs = (d: ScanDetail) => d.findings.filter((f) => (f.type ?? 'bug') === 'bug' && (f.customerStatus ?? 'open') === 'open');

/** CI gate: fail when the verdict is not-ready, or when any open verified bug is at least as severe as `failOn`.
 *  With `only` (the bugs a change introduced, see compareScans), only those count. */
export function ciGate(d: ScanDetail, failOn: FailOn, only?: FindingSummary[]): { failed: boolean; reason: string } {
  if (failOn === 'never') return { failed: false, reason: 'gate disabled (--fail-on never)' };
  if (failOn === 'not-ready' && !only) {
    return d.scan.verdict === 'not-ready'
      ? { failed: true, reason: `verdict is not-ready: ${(d.scan.verdictReasons ?? []).join('; ')}` }
      : { failed: false, reason: `verdict is ${d.scan.verdict}` };
  }
  // "not-ready" over new bugs only: what blocks going live is S1 / S2.
  const worst: Severity = failOn === 'not-ready' ? 'S2' : failOn;
  const open = (only ?? openBugs(d)).filter((f) => SEV_RANK[f.severity] <= SEV_RANK[worst]);
  const what = only ? 'new bug(s)' : 'open bug(s)';
  return open.length
    ? { failed: true, reason: `${open.length} ${what} at ${worst} or worse: ${open.slice(0, 5).map((f) => `[${f.severity}] ${f.title}`).join('; ')}` }
    : { failed: false, reason: `no ${only ? 'new ' : 'open '}bugs at ${worst} or worse` };
}

/** The same problem on another host (a preview site vs production): rule + title, addresses'
 *  hosts removed. Mirrors the server's grouping key (rule + problem statement). */
export const comparableKey = (f: FindingSummary) => `${f.ruleId ?? ''}|${f.title.replace(/https?:\/\/[^/\s)"']+/g, '').replace(/\s+/g, ' ').trim()}`;

/** Open bugs a change introduced, fixed and kept, against a baseline scan (main / production). */
export function compareScans(current: ScanDetail, baseline: ScanDetail): { added: FindingSummary[]; fixed: FindingSummary[]; kept: FindingSummary[] } {
  const before = new Map(openBugs(baseline).map((f) => [comparableKey(f), f]));
  const now = openBugs(current);
  const nowKeys = new Set(now.map(comparableKey));
  return {
    added: now.filter((f) => !before.has(comparableKey(f))),
    kept: now.filter((f) => before.has(comparableKey(f))),
    fixed: [...before.entries()].filter(([k]) => !nowKeys.has(k)).map(([, f]) => f),
  };
}

/** A Markdown comment for a pull request: the verdict, what the change introduced and fixed. */
/** Marks Proov's own pull-request comment, so a workflow updates that comment and no other. */
export const PR_SUMMARY_MARK = '<!-- proov-pr-summary -->';

/** Text from the scanned site made inert in GitHub Markdown: no formatting, links, images or HTML
 *  of its own, and no @mention or #123 reference (GitHub ignores a backslash before those; an
 *  invisible word joiner stops them). Only real web addresses stay links, as <autolinks>. The same
 *  rule as @proov/pipeline's inertMarkdown, kept here because this package depends on no other
 *  Proov package; apps/api/src/inert-markdown.test.ts holds the two to the same output. */
export function inertMarkdown(text: string): string {
  const plain = (t: string) =>
    t
      .replace(/[\\`*_{}[\]<>!|~&]/g, (c) => `\\${c}`)
      .replace(/@(?=[\w-])/g, '@\u2060')
      .replace(/#(?=\d)/g, '#\u2060')
      .replace(/([!$&])(?=\d)/g, '$1\u2060')
      .replace(/([~%])(?=[\w"])/g, '$1\u2060');
  return text
    .split(/(https?:\/\/[^\s<>"'`]+)/)
    .map((part, i) => {
      if (i % 2 === 0) return plain(part);
      const [, url = part, tail = ''] = /^(.*?)([).,;:!?]*)$/.exec(part) ?? [];
      return isWebAddress(url) ? `<${url}>${plain(tail)}` : plain(part);
    })
    .join('');
}

function isWebAddress(u: string): boolean {
  try {
    const { hostname } = new URL(u);
    return /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(hostname);
  } catch {
    return false;
  }
}

const OUTCOME_MARK = { passed: '✅', failed: '❌', 'not-verified': '⚪' } as const;
const OUTCOME_WORDS = { passed: 'works', failed: 'does not work', 'not-verified': 'not verified' } as const;

/** The "Change tested" lines of a pull-request comment: the ticket, then each check and how it went. */
export function changeSection(c: ChangeOutcome | undefined): string[] {
  if (!c) return [];
  const ticket = c.ticket ? (c.ticket.url && /^https?:\/\//.test(c.ticket.url) ? `[${inertMarkdown(c.ticket.key)}](${c.ticket.url})` : inertMarkdown(c.ticket.key)) : '';
  const about = [ticket && c.ticket ? `${ticket} ${inertMarkdown(c.ticket.title)}` : '', c.files?.length ? `${c.files.length} file(s) changed` : ''].filter(Boolean).join(' · ');
  const lines = ['**Change tested**' + (about ? ` — ${about}` : '')];
  if (!c.results?.length) lines.push('- No checks were run for the change.');
  return [...lines, ...checkLines(c), ''];
}

/** The main journeys a scan walked (scan.coverage.journeys), for a comment or an agent. */
export function journeysSection(j: Pick<ChangeOutcome, 'results' | 'notes'> | undefined): string[] {
  if (!j?.results?.length) return [];
  const works = j.results.filter((r) => r.outcome === 'passed').length;
  return [`**Main journeys** — ${works} of ${j.results.length} work`, ...checkLines(j), ''];
}

/** Each check walked (works / does not work, with the reason), then the notes; all made inert. */
function checkLines(c: Pick<ChangeOutcome, 'results' | 'notes'>): string[] {
  return [
    ...(c.results ?? []).map((r) => `- ${OUTCOME_MARK[r.outcome]} ${inertMarkdown(r.name)} — ${OUTCOME_WORDS[r.outcome]}${r.outcome !== 'passed' && r.reason ? `: ${inertMarkdown(r.reason)}` : ''}`),
    ...(c.notes ?? []).map((n) => `> ${inertMarkdown(n)}`),
  ];
}

export function prSummary(d: ScanDetail, o: { reportUrl: string; gate: { failed: boolean; reason: string }; compare?: ReturnType<typeof compareScans> | null; baseline?: string }): string {
  const line = (f: FindingSummary) => `- **${f.severity}** ${inertMarkdown(f.title)} — ${f.url}`;
  const bugs = openBugs(d);
  const head = `### Proov: ${o.gate.failed ? '❌ failed' : '✅ passed'} — verdict \`${d.scan.verdict ?? d.scan.status}\``;
  const parts = [PR_SUMMARY_MARK, head, '', `${inertMarkdown(o.gate.reason)}. [Full report](${o.reportUrl})`, ''];
  parts.push(...changeSection(d.scan.coverage?.['change'] as ChangeOutcome | undefined));
  parts.push(...journeysSection(d.scan.coverage?.['journeys'] as ChangeOutcome | undefined));
  if (o.compare) {
    parts.push(`Compared with the latest scan of ${o.baseline ?? 'the baseline'}: **${o.compare.added.length} new**, ${o.compare.fixed.length} fixed, ${o.compare.kept.length} already there.`, '');
    if (o.compare.added.length) parts.push('**New in this change**', ...o.compare.added.slice(0, 15).map(line), '');
    if (o.compare.fixed.length) parts.push('<details><summary>Fixed by this change</summary>', '', ...o.compare.fixed.slice(0, 15).map(line), '', '</details>', '');
  } else if (bugs.length) {
    parts.push(`**${bugs.length} open bug(s)**`, ...bugs.slice(0, 15).map(line), '');
  } else {
    parts.push('No open bugs.', '');
  }
  return parts.join('\n');
}
