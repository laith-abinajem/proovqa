// The lab: runs Proov on every open pull request of its test projects (bugzoo/lab/expected.json), with
// the real AI, as CI would, and scores it. Results survive a restart: a finished run is not run again.
//   set -a; . ./.env; set +a; tsx scripts/lab/run.mts [--repo proov-lab-shop] [--fresh] [--max-usd 2.5]
// The projects are cloned in PROOV_LAB_DIR (default ~/proov-lab/work), each with its own git login.

import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const ROOT = new URL('../../', import.meta.url).pathname;
const P = `${ROOT}packages`;
const { createDb, schema } = await import(`${P}/db/src/index.ts`);
const pipeline = await import(`${P}/pipeline/src/index.ts`);
const { AiGateway, BudgetLedger, makeModelClient } = await import(`${P}/ai-gateway/src/index.ts`);
const { vaultKeyFrom } = await import(`${P}/auth-kit/src/index.ts`);
const { createStorage } = await import(`${P}/storage/src/index.ts`);
const { loadConfig } = await import(`${P}/config/src/index.ts`);
const { commentOnIssueChecked, findTicketChecked } = await import(`${P}/trackers/src/index.ts`);
const { gitChange } = await import(`${ROOT}apps/cli/src/git-change.ts`);
const { eq } = await import(`${P}/pipeline/node_modules/drizzle-orm/index.js`);

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const LAB = process.env['PROOV_LAB_DIR'] ?? join(homedir(), 'proov-lab');
const RESULTS = join(LAB, 'results');
mkdirSync(RESULTS, { recursive: true });
const FRESH = process.argv.includes('--fresh');
const ONLY = arg('repo');
const MAX_USD = Number(arg('max-usd') ?? 2.5);
/** What one scan may spend at most: the gateway stops its AI there. */
const SCAN_USD = Number(arg('scan-usd') ?? 0.5);

const helper = spawnSync(process.env['PROOV_GIT_HELPER'] ?? join(homedir(), '.local/bin/proov-git-credential'), ['get'], { encoding: 'utf8' });
const token = /^password=(.+)$/m.exec(helper.stdout ?? '')?.[1]?.trim();
if (!token) throw new Error('no GitHub token from the Proov credential helper');

interface Planted {
  id: string;
  look: string;
}
interface Repo {
  name: string;
  kind: string;
  port: number;
  /** What this project's forms take. The lab's apps keep it in memory and send nothing. */
  testPhone?: string;
  /** Pages an app really has: reaching them is what a login is for, and what a score cannot hide. */
  mustReach?: string[];
  /** What each test account is to choose after signing in, as an owner would name it. */
  choose?: Record<string, string>;
  pulls: Record<string, { planted: Planted[]; wrongPass?: string[] }>;
}
const lab = JSON.parse(readFileSync(`${ROOT}bugzoo/lab/expected.json`, 'utf8')) as { owner: string; repos: Repo[] };

const github = async (path: string, init: RequestInit = {}) => {
  const r = await fetch(`https://api.github.com${path}`, { ...init, headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'proov-lab', 'content-type': 'application/json' } });
  return r.json() as Promise<unknown>;
};
const account = (await github('/user')) as { login: string };
if (account.login !== lab.owner) throw new Error(`the GitHub token is not ${lab.owner}'s: stopping`);

const cfg = loadConfig();
const db = createDb(cfg.DATABASE_URL);
const vaultKey = vaultKeyFrom(cfg.VAULT_KEY);
const storage = createStorage({ driver: cfg.STORAGE_DRIVER, fsRoot: cfg.STORAGE_FS_ROOT, s3: { endpoint: cfg.S3_ENDPOINT, accessKey: cfg.S3_ACCESS_KEY, secretKey: cfg.S3_SECRET_KEY, bucket: cfg.S3_BUCKET } });
const model = makeModelClient(cfg.ANTHROPIC_API_KEY!);
const [org] = await db.select({ id: schema.organizations.id }).from(schema.organizations).where(eq(schema.organizations.plan, 'internal')).limit(1);
if (!org) throw new Error('no internal organization in this database');

interface LabConfig {
  start: string;
  envType: 'test' | 'production';
  logins: { role: string; path: string; username: string; password: string }[];
  token?: { env: string; value: string };
}
interface Finding {
  fingerprint: string;
  ruleId: string | null;
  type: string;
  severity: string;
  title: string;
  actual: string;
}

async function startApp(dir: string, config: LabConfig, port: number): Promise<ChildProcess> {
  const [cmd, ...args] = config.start.split(' ');
  const child = spawn(cmd!, args, { cwd: dir, stdio: 'ignore', env: { ...process.env, PORT: String(port), ...(config.token ? { [config.token.env]: config.token.value } : {}) } });
  for (let i = 0; i < 50; i++) {
    const up = await fetch(`http://127.0.0.1:${port}/`).then(
      () => true,
      () => false,
    );
    if (up) return child;
    await new Promise((r) => setTimeout(r, 200));
  }
  child.kill();
  throw new Error(`the app did not start on port ${port}`);
}

let spent = 0;

async function runOne(repo: Repo, label: string, pr?: { number: number; title: string; body: string; head: string }) {
  const out = join(RESULTS, `${repo.name}-${label}.json`);
  if (!FRESH && existsSync(out)) {
    console.log(`  ${label}: already run`);
    return JSON.parse(readFileSync(out, 'utf8')) as { findings: Finding[]; usd: number };
  }
  const dir = join(LAB, 'work', repo.name);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  git('fetch', '-q', 'origin');
  git('checkout', '-q', '--detach', pr ? `origin/${pr.head}` : 'origin/main');
  const config = JSON.parse(readFileSync(join(dir, 'proov.lab.json'), 'utf8')) as LabConfig;
  const base = `http://127.0.0.1:${repo.port}/`;
  const { projectId } = await pipeline.getOrCreateProject(db, base, org!.id);
  for (const l of config.logins) await pipeline.saveLogin(db, vaultKey, projectId, { role: l.role, ...(repo.choose?.[l.role] ? { entryChoice: repo.choose[l.role] } : {}), loginUrl: `http://127.0.0.1:${repo.port}${l.path}`, username: l.username, password: l.password, keepDays: 1 });
  if (config.token) await pipeline.setApiToken(db, vaultKey, projectId, config.token.value);
  if (repo.testPhone) await pipeline.setTestPhone(db, vaultKey, projectId, repo.testPhone);
  await pipeline.saveTracker(db, vaultKey, projectId, 'github', `GitHub · ${lab.owner}/${repo.name}`, { kind: 'github', token, repo: `${lab.owner}/${repo.name}` });

  const options: Record<string, unknown> = { maxPages: 15, maxFullPages: 3, envType: config.envType, submitForms: true };
  if (pr) {
    const run = (cmd: string, args: string[]) => execFileSync(cmd, args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const input = gitChange({}, run, { base: 'origin/main', summary: pr.body, ticket: `#${pr.number}` });
    if ('error' in input) throw new Error(input.error);
    const ctx = pipeline.changeContextFrom({ ...input, title: pr.title }, new URL(base).origin);
    if (!ctx || 'error' in ctx) throw new Error(`the change was refused: ${JSON.stringify(ctx)}`);
    options['change'] = { ...ctx, reportTo: `#${pr.number}`, trackerProjectId: projectId };
    console.log(`  ${label}: ${input.impact?.length ?? 0} changed function(s) used elsewhere, ${input.routes?.length ?? 0} route(s) in the code`);
  }

  const app = await startApp(dir, config, repo.port);
  const started = Date.now();
  let ledger: { spentUsd: number } | undefined;
  try {
    const scanId = await pipeline.createScan(db, base, options, { orgId: org!.id });
    const done = await pipeline.runScan(scanId, {
      db,
      storage,
      vaultKey,
      trustTargets: true,
      userAgent: cfg.SCANNER_USER_AGENT,
      defaults: { maxPages: 15, maxFullPages: 3 },
      ai: {
        makeGateway: (orgId: string, knownSecrets: string[]) => {
          const l = new BudgetLedger({ usd: SCAN_USD });
          ledger = l;
          return new AiGateway({ ledger: l, allowance: pipeline.orgAllowance(db, orgId), client: model, knownSecrets });
        },
      },
      findTicket: (c: unknown, texts: string[]) => findTicketChecked(c, texts),
      commentOnTicket: (c: unknown, key: string, markdown: string) => commentOnIssueChecked(c, key, markdown),
      reportUrl: (id: string) => `${cfg.PUBLIC_BASE_URL}/#/scan/${id}`,
    });
    const [row] = await db.select().from(schema.scans).where(eq(schema.scans.id, scanId));
    const findings = (await db.select({ fingerprint: schema.findings.fingerprint, ruleId: schema.findings.ruleId, type: schema.findings.type, severity: schema.findings.severity, title: schema.findings.title, actual: schema.findings.actual }).from(schema.findings).where(eq(schema.findings.scanId, scanId))) as Finding[];
    const change = ((row.coverage ?? {}) as { change?: { ticket?: { key: string }; results: { name: string; outcome: string; reason?: string; steps: string[] }[]; notes: string[] } }).change;
    const usd = ledger?.spentUsd ?? 0;
    spent += usd;
    const visitedRows = await db.select({ url: schema.pages.url }).from(schema.pageResults).innerJoin(schema.pages, eq(schema.pageResults.pageId, schema.pages.id)).where(eq(schema.pageResults.scanId, scanId));
    const visited = [...new Set(visitedRows.map((p: { url: string | null }) => (p.url ?? '').replace(base.replace(/\/$/, ''), '')))];
    const result = { visited, repo: repo.name, label, scanId, status: done.status, error: row.error ?? null, seconds: Math.round((Date.now() - started) / 1000), usd, verdict: row.verdict, pagesTested: ((row.coverage ?? {}) as { pagesTested?: number }).pagesTested ?? null, change, findings };
    writeFileSync(out, JSON.stringify(result, null, 2));
    return result;
  } finally {
    app.kill();
    await pipeline.removeTracker(db, projectId);
    if (config.token) await pipeline.clearApiToken(db, projectId);
    for (const l of await pipeline.listLogins(db, projectId)) await pipeline.deleteLogin(db, projectId, l.id);
  }
}

const lines: string[] = [];
const say = (s: string) => {
  console.log(s);
  lines.push(s);
};
let code = 0;
let wrongPasses = 0;
for (const repo of lab.repos) {
  if (ONLY && repo.name !== ONLY) continue;
  if (spent > MAX_USD) {
    say(`Stopped at $${spent.toFixed(2)}: over the --max-usd limit.`);
    break;
  }
  say(`\n## ${repo.name} — ${repo.kind}`);
  const baseline = await runOne(repo, 'main');
  if (repo.mustReach) {
    const seen = (baseline as { visited?: string[] }).visited ?? [];
    const never = repo.mustReach.filter((m) => !seen.includes(m));
    if (never.length) code = 1;
    say(`- reach: ${repo.mustReach.length - never.length} of ${repo.mustReach.length} pages${never.length ? ` (never saw: ${never.join(', ')})` : ''}`);
  }
  const known = new Set(baseline.findings.map((f) => f.fingerprint));
  const open = (await github(`/repos/${lab.owner}/${repo.name}/pulls?state=open`)) as { number: number; title: string; body: string | null; head: { ref: string } }[];
  for (const pr of open) {
    if (spent > MAX_USD) break;
    const truth = repo.pulls[pr.head.ref];
    if (!truth) continue;
    const run = await runOne(repo, `pr${pr.number}`, { number: pr.number, title: pr.title, body: pr.body ?? '', head: pr.head.ref });
    const fresh = run.findings.filter((f) => !known.has(f.fingerprint));
    const changeResults = (run as { change?: { results: { name: string; verify?: string; outcome: string; reason?: string }[] } }).change?.results ?? [];
    const texts = [...fresh.map((f) => `${f.ruleId} ${f.title} ${f.actual}`.replace(/\s+/g, ' ')), ...changeResults.filter((r) => r.outcome === 'failed').map((r) => `${r.name} ${r.reason ?? ''}`.replace(/\s+/g, ' '))];
    say(`\n### PR #${pr.number} ${pr.title} (${truth.planted.length ? `${truth.planted.length} bugs planted` : 'clean'})`);
    for (const p of truth.planted) {
      const caught = texts.some((t) => new RegExp(p.look, 'i').test(t));
      if (!caught) code = 1;
      say(`- ${caught ? 'caught' : '**MISSED**'}: ${p.id}`);
    }
    // A check that says a planted bug's behaviour works: the bug may be caught elsewhere, and the line is still wrong.
    for (const r of changeResults) {
      if (r.outcome === 'passed' && truth.wrongPass?.some((w) => new RegExp(w, 'i').test(`${r.name} ${r.verify ?? ''}`))) {
        code = 1;
        wrongPasses++;
        say(`- **WRONG PASS**: ${r.name}`);
      }
    }
    const bugs = fresh.filter((f) => f.type === 'bug');
    if (!truth.planted.length) {
      if (bugs.length) code = 1;
      say(`- new bugs reported on this clean change: ${bugs.length}`);
      for (const f of bugs) say(`  - **FALSE ALARM** ${f.ruleId}: ${f.title}`);
    }
    const counts = changeResults.reduce<Record<string, number>>((m, r) => ((m[r.outcome] = (m[r.outcome] ?? 0) + 1), m), {});
    say(`- checks: ${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', ') || 'none'}; new findings: ${fresh.length} (${bugs.length} bugs)`);
  }
}
say(`\nWrong passes: ${wrongPasses}`);
say(`AI spent in this run: $${spent.toFixed(4)}`);
writeFileSync(join(RESULTS, 'summary.md'), `${lines.join('\n')}\n`);
process.exit(code);
