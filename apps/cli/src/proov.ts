// proov — command line for CI pipelines and terminals. Talks to a Proov API (no database needed).
//
//   proov ci <url> [--api URL] [--preset quick|standard|deep] [--fail-on not-ready|S1|S2|S3|S4|never]
//                  [--junit FILE] [--json FILE] [--timeout MINUTES] [--env production|test]
//   proov preview <url> [--api URL] [--preset …]
//
// Exit codes: 0 passed · 1 gate failed · 2 scan failed or bad input · 3 timed out.
// The API URL can also come from PROOV_API_URL (default http://localhost:3001).

import { writeFileSync } from 'node:fs';
import { ciGate, PRESETS, ProovApiError, ProovClient, type FailOn, type Preset } from '@proov/client';

export interface CliArgs {
  cmd: string;
  target: string;
  api: string;
  preset: Preset;
  failOn: FailOn;
  junit?: string;
  json?: string;
  timeoutMin: number;
  env?: 'production' | 'test';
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
  return {
    cmd,
    target,
    api: opt('api') ?? env['PROOV_API_URL'] ?? 'http://localhost:3001',
    preset,
    failOn,
    timeoutMin,
    ...(junit ? { junit } : {}),
    ...(json ? { json } : {}),
    ...(e ? { env: e } : {}),
  };
}

const USAGE = `usage:
  proov ci <url> [--api URL] [--preset quick|standard|deep] [--fail-on not-ready|S1|S2|S3|S4|never]
                 [--junit FILE] [--json FILE] [--timeout MINUTES] [--env production|test]
  proov preview <url> [--api URL] [--preset quick|standard|deep]`;

export async function main(argv: string[], env: Record<string, string | undefined>, client?: ProovClient): Promise<number> {
  const a = parseArgs(argv, env);
  if ('error' in a) {
    console.error(`proov: ${a.error}\n\n${USAGE}`);
    return 2;
  }
  const c = client ?? new ProovClient(a.api);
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
    const gate = ciGate(d, a.failOn);
    console.log(`\nproov: verdict ${d.scan.verdict} · ${bugs.length} verified bug(s) · report ${a.api.replace(/\/+$/, '')}/#/scan/${scanId}`);
    for (const f of bugs.slice(0, 10)) console.log(`  [${f.severity}] ${f.title} — ${f.url}`);
    console.log(`proov: ${gate.failed ? 'FAILED' : 'passed'} — ${gate.reason}`);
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
