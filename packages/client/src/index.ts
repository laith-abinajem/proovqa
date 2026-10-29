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
}

export interface ScanDetail {
  scan: ScanSummary;
  findings: FindingSummary[];
  pages: { url: string; status: string; depth: string; findings: number }[];
}

/** Effort presets — the same numbers the dashboard offers. Deep also checks the key pages in
 *  Safari's engine (WebKit, as an iPhone) and Firefox. */
export const PRESETS = {
  quick: { maxPages: 10, maxFullPages: 3, lightBrowser: false, engines: [] },
  standard: { maxPages: 40, maxFullPages: 10, lightBrowser: true, engines: [] },
  deep: { maxPages: 150, maxFullPages: 30, lightBrowser: true, engines: ['webkit', 'firefox'] },
} as const;
export type Preset = keyof typeof PRESETS;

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
  ) {
    this.base = baseUrl.replace(/\/+$/, '');
  }

  private async req(path: string, init: RequestInit = {}): Promise<Response> {
    const res = await this.fetchImpl(this.base + path, {
      ...init,
      headers: { ...(init.body ? { 'content-type': 'application/json' } : {}), ...(init.headers as Record<string, string> | undefined) },
    });
    if (!res.ok) {
      const body = await res.text();
      let msg = body;
      try {
        msg = (JSON.parse(body) as { error?: string }).error ?? body;
      } catch {
        /* plain-text error body */
      }
      throw new ProovApiError(`${init.method ?? 'GET'} ${path} → ${res.status}: ${msg.slice(0, 300)}`, res.status);
    }
    return res;
  }

  async startScan(target: string, opts: { preset?: Preset; maxPages?: number; maxFullPages?: number; envType?: 'production' | 'test' } = {}): Promise<string> {
    const p = PRESETS[opts.preset ?? 'standard'];
    const body = {
      target,
      maxPages: opts.maxPages ?? p.maxPages,
      maxFullPages: opts.maxFullPages ?? p.maxFullPages,
      lightBrowser: p.lightBrowser,
      engines: p.engines,
      ...(opts.envType ? { envType: opts.envType } : {}),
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

/** CI gate: fail when the verdict is not-ready, or when any open verified bug is at least as severe as `failOn`. */
export function ciGate(d: ScanDetail, failOn: FailOn): { failed: boolean; reason: string } {
  if (failOn === 'never') return { failed: false, reason: 'gate disabled (--fail-on never)' };
  if (failOn === 'not-ready') {
    return d.scan.verdict === 'not-ready'
      ? { failed: true, reason: `verdict is not-ready: ${(d.scan.verdictReasons ?? []).join('; ')}` }
      : { failed: false, reason: `verdict is ${d.scan.verdict}` };
  }
  const open = d.findings.filter((f) => (f.type ?? 'bug') === 'bug' && (f.customerStatus ?? 'open') === 'open' && SEV_RANK[f.severity] <= SEV_RANK[failOn]);
  return open.length
    ? { failed: true, reason: `${open.length} open bug(s) at ${failOn} or worse: ${open.slice(0, 5).map((f) => `[${f.severity}] ${f.title}`).join('; ')}` }
    : { failed: false, reason: `no open bugs at ${failOn} or worse` };
}
