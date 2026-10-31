// proov — command line for CI pipelines and terminals. Talks to a Proov API (no database needed).
//
//   proov ci <url> [--api URL] [--preset page|quick|standard|deep] [--fail-on not-ready|S1|S2|S3|S4|never]
//                  [--junit FILE] [--json FILE] [--timeout MINUTES] [--env production|test]
//                  [--baseline URL] [--new-only] [--summary FILE]
//   (a pull-request preview: --baseline compares with the latest scan of production / main,
//    --new-only fails only on bugs the change introduced, --summary writes a PR comment)
//   proov preview <url> [--api URL] [--preset …]
//
// Exit codes: 0 passed · 1 gate failed · 2 scan failed or bad input · 3 timed out.
// The API URL can also come from PROOV_API_URL (default http://localhost:3001), and the API key
// from PROOV_API_KEY (Integrations → API keys in the dashboard).

import { writeFileSync } from 'node:fs';
import { ciGate, compareScans, PRESETS, prSummary, ProovApiError, ProovClient, type FailOn, type Preset, type ScanDetail } from '@proov/client';

export interface CliArgs {
  cmd: string;
  target: string;
  api: string;
  /** PROOV_API_KEY: sent with every request. */
  apiKey?: string;
  preset: Preset;
  failOn: FailOn;
  junit?: string;
  json?: string;
  timeoutMin: number;
  env?: 'production' | 'test';
  baseline?: string;
  newOnly?: boolean;
  summary?: string;
}

const FAIL_ON = new Set(['not-ready', 'S1', 'S2', 'S3', 'S4', 'never']);

export function parseArgs(argv: string[], env: Record<string, string | undefined> = {}): CliArgs | { error: string } {
  const [cmd = '', target = '', ...rest] = argv;
  const opt = (name: string) => {
    const i = rest.indexOf(`--${name}`);
    return i >= 0 ? rest[i + 1] : undefined;
  };
  if (cmd !== 'ci' && cmd !== 'preview') return { error: `unknown command "${cmd}"` };
  if (!/^https?:\/\//i.test(target)) return { error: 'give the website address to test, e.g. https://staging.shop.com' };
  const preset = (opt('preset') ?? 'standard') as Preset;
  if (!(preset in PRESETS)) return { error: `--preset must be one of ${Object.keys(PRESETS).join(', ')}` };
  const failOn = (opt('fail-on') ?? 'not-ready') as FailOn;
  if (!FAIL_ON.has(failOn)) return { error: `--fail-on must be one of ${[...FAIL_ON].join(', ')}` };
  const timeoutMin = Number(opt('timeout') ?? 30);
  if (!(timeoutMin > 0)) return { error: '--timeout must be a number of minutes' };
  const e = opt('env');
  if (e !== undefined && e !== 'production' && e !== 'test') return { error: '--env must be production or test' };
  const junit = opt('junit');
  const json = opt('json');
  const baseline = opt('baseline');
  if (baseline !== undefined && !/^https?:\/\//i.test(baseline)) return { error: '--baseline must be the address of the site to compare with, e.g. https://shop.com' };
  const newOnly = rest.includes('--new-only');
  if (newOnly && !baseline) return { error: '--new-only needs --baseline (the site to compare with)' };
  const summary = opt('summary');
  return {
    cmd,
    target,
    api: opt('api') ?? env['PROOV_API_URL'] ?? 'http://localhost:3001',
    ...(env['PROOV_API_KEY'] ? { apiKey: env['PROOV_API_KEY'] } : {}),
    preset,
    failOn,
    timeoutMin,
    ...(junit ? { junit } : {}),
    ...(json ? { json } : {}),
    ...(e ? { env: e } : {}),
    ...(baseline ? { baseline } : {}),
    ...(newOnly ? { newOnly } : {}),
    ...(summary ? { summary } : {}),
  };
}

/** The latest finished scan of the whole site at `url` (same origin), or null. A "This page"
 *  scan tested one address: as a baseline it would make every other page's bugs look new. */
async function latestScanOf(c: ProovClient, url: string): Promise<ScanDetail | null> {
  const origin = new URL(url).origin;
  const hits = (await c.listScans()).filter((s) => s.status === 'done' && !!s.target && /^https?:/.test(s.target) && new URL(s.target).origin === origin);
  for (const hit of hits.slice(0, 5)) {
    const d = await c.getScan(hit.id);
    if (d.scan.options?.['onlyPage'] !== true) return d;
  }
  return null;
}

const USAGE = `usage:
  proov ci <url> [--api URL] [--preset page|quick|standard|deep] [--fail-on not-ready|S1|S2|S3|S4|never]
                 [--junit FILE] [--json FILE] [--timeout MINUTES] [--env production|test]
                 [--baseline URL] [--new-only] [--summary FILE]
  proov preview <url> [--api URL] [--preset page|quick|standard|deep]`;

export async function main(argv: string[], env: Record<string, string | undefined>, client?: ProovClient): Promise<number> {
  const a = parseArgs(argv, env);
  if ('error' in a) {
    console.error(`proov: ${a.error}\n\n${USAGE}`);
    return 2;
  }
  const c = client ?? new ProovClient(a.api, fetch, a.apiKey);
  try {
    if (a.cmd === 'preview') {
      console.log(JSON.stringify(await c.preview(a.target, a.preset), null, 2));
      return 0;
    }
    const scanId = await c.startScan(a.target, { preset: a.preset, ...(a.env ? { envType: a.env } : {}) });
    console.log(`proov: scan ${scanId} started (${a.preset}) for ${a.target}`);
    let last = '';
    const d = await c.waitForScan(scanId, {
      timeoutMs: a.timeoutMin * 60_000,
      onProgress: (s) => {
        const m = s.progress?.message ?? s.status;
        if (m !== last) console.log(`  … ${m}`);
        last = m;
      },
    });
    if (d.scan.status === 'failed') {
      console.error(`proov: scan failed — ${d.scan.error ?? 'unknown error'}`);
      return 2;
    }
    if (a.junit) writeFileSync(a.junit, await c.text(`/api/scans/${scanId}/junit.xml`));
    if (a.json) writeFileSync(a.json, await c.text(`/api/scans/${scanId}/export.json`));
    const bugs = d.findings.filter((f) => (f.type ?? 'bug') === 'bug');
    const reportUrl = `${a.api.replace(/\/+$/, '')}/#/scan/${scanId}`;
    // A pull-request preview: what the change introduced, against production / main.
    let compare: ReturnType<typeof compareScans> | null = null;
    if (a.baseline) {
      const base = await latestScanOf(c, a.baseline);
      if (base) compare = compareScans(d, base);
      else console.warn(`proov: no finished scan of ${a.baseline} to compare with — run "proov ci ${a.baseline}" on your main branch first; every bug counts.`);
    }
    const gate = ciGate(d, a.failOn, a.newOnly && compare ? compare.added : undefined);
    console.log(`\nproov: verdict ${d.scan.verdict} · ${bugs.length} verified bug(s) · report ${reportUrl}`);
    if (compare) console.log(`proov: against ${a.baseline}: ${compare.added.length} new, ${compare.fixed.length} fixed, ${compare.kept.length} already there`);
    for (const f of (compare ? compare.added : bugs).slice(0, 10)) console.log(`  [${f.severity}] ${f.title} — ${f.url}`);
    console.log(`proov: ${gate.failed ? 'FAILED' : 'passed'} — ${gate.reason}`);
    if (a.summary) writeFileSync(a.summary, prSummary(d, { reportUrl, gate, compare, ...(a.baseline ? { baseline: a.baseline } : {}) }));
    return gate.failed ? 1 : 0;
  } catch (e) {
    if (e instanceof ProovApiError && e.status === 408) {
      console.error(`proov: ${e.message}`);
      return 3;
    }
    console.error(`proov: ${(e as Error).message}`);
    return 2;
  }
}
