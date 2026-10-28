# Running Proov locally

Everything runs on your machine — no cloud needed.

## Prerequisites

- Node 20+ (CI uses 22) and pnpm 9 (`corepack enable`)
- Docker + Docker Compose

## One command

```bash
pnpm install
pnpm dev
```

`pnpm dev` creates `.env` from `.env.example` if missing, starts Postgres + SeaweedFS (S3 storage) + Mailpit, applies migrations, installs Chromium the first time, and starts the API with the dashboard, the scan worker and the monitor scheduler.

| What | Where |
|---|---|
| Dashboard | http://localhost:3001 |
| ProovBot page | http://localhost:3001/bot |
| Test emails (monitor alerts) | http://localhost:8025 (Mailpit) |
| Postgres | `localhost:5433`, user / password / db `proov` |
| S3 storage | `http://localhost:9102` (keys in `.env.example`) |

`LOCAL_DEV_TRUST_TARGETS=true` (the default in `.env.example`) treats every target as owner-verified so you can test click-through checks and see security details on your own sites. It is refused when `NODE_ENV=production`.

## Using it

- **Scan:** paste a URL (or a local file path such as `./bugzoo/p1-small/index.html`), pick Quick / Standard / Deep, optionally **Preview plan** to see every page and the time estimate first, then **Scan**.
- **Results:** verdict, scores, "What we need from you", findings with screenshots (filter by type, severity, category), **Copy fix prompt** / **Copy as issue** on each finding, review actions (accept risk, won't fix, not a bug), page gallery, checklist, coverage.
- **Export ▾:** all fix prompts, JSON, JUnit XML, evidence zip (reports + screenshots + SHA-256 manifest). **Share** creates an expiring link (no security details). **Monitor** schedules re-scans with change-only email / Slack alerts.

## CLI

```bash
# One-off scan straight into the database, reports written to apps/worker/out/
pnpm scan https://example.com --pages 40 --full 8

# CI gate against a running API (exit 0 pass · 1 gate failed · 2 scan failed · 3 timed out)
pnpm proov ci https://staging.example.com --preset standard --fail-on S2 --junit proov.xml --json proov.json
pnpm proov preview https://example.com          # plan only, no scan
```

`--api` (or `PROOV_API_URL`) points the CLI at another Proov API.

## MCP server (coding agents)

```bash
# Claude Code (any other MCP client: same command, stdio transport)
claude mcp add proov -e PROOV_API_URL=http://localhost:3001 -- /home/laith/ai-qa/node_modules/.bin/tsx /home/laith/ai-qa/apps/mcp/src/bin.ts
```

Start it directly as above — not through `pnpm run`, which prints a banner on stdout (the protocol channel).

Tools: `start_scan`, `wait_for_scan`, `get_scan`, `list_findings`, `get_fix_prompt`, `preview_plan`. Typical loop: start a scan of your staging site → wait → fetch the fix prompt of each bug → fix → scan again.

## Separate worker (optional)

Set `EMBEDDED_WORKER=false` in `.env` and run `pnpm worker` in another terminal (queue worker + monitor scheduler). Several workers can run at once: jobs and monitor runs are claimed with `FOR UPDATE SKIP LOCKED`, and running jobs send a heartbeat so they are not reclaimed.

## Quality gate (what CI runs)

```bash
pnpm -r typecheck
pnpm -r test         # needs Postgres running (DB tests use a separate proov_test database) and Chromium
pnpm boundaries
```

The pipeline tests include an end-to-end run of the bug zoo over HTTP: every planted bug must be caught and every clean trap must stay silent.

## AI

The AI flow agent (logins, checkout, feature tests) needs `ANTHROPIC_API_KEY` in `.env`. Without it, Proov runs every deterministic check and lists the flows as "not tested".
