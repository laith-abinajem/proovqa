# Running Proov locally

Everything runs on your machine — no cloud needed. (We stay local to build and test for now.)

## Prerequisites

- Node 20+ (CI uses 22) and pnpm 9 (`corepack enable`)
- Docker + Docker Compose

## 1. Start the local stack

```bash
docker compose up -d        # postgres (5433), minio (9102/9103), mailpit (8025/1025)
cp .env.example .env        # defaults already match docker-compose
```

- Mailpit UI (test emails): http://localhost:8025
- MinIO console (storage):   http://localhost:9103  (user `proov` / pass `proovproov`)

## 2. Install + set up the database

```bash
pnpm install
export DATABASE_URL=postgres://proov:proov@localhost:5433/proov
pnpm --filter @proov/db db:migrate      # creates the 14 tables
```

## 3. Run a scan end-to-end

```bash
# the bug zoo (a local file):
pnpm --filter @proov/worker scan ../../bugzoo/p1-small/index.html

# or any public URL (HTML-level checks for now):
pnpm --filter @proov/worker scan https://example.com
```

It prints the verdict + findings, stores them in Postgres (`scans`, `findings`, `page_results`),
and writes `apps/worker/out/report-en.html` and `report-ar.html`.

## 4. Quality gate (what CI runs)

```bash
pnpm -r typecheck
pnpm -r test
pnpm boundaries
```

## What works now vs later

- **Now:** HTML/header-level detection (SEO, content, Arabic/RTL, forms, passive security),
  verdict, DB storage, bilingual report. See [STATUS.md](STATUS.md).
- **Next (needs Playwright):** `pnpm --filter @proov/browser exec playwright install chromium`
  then the browser detectors (axe, Lighthouse, responsive) and the agent flow pass.
- **AI:** set `ANTHROPIC_API_KEY` in `.env` to swap the stub model client for real Claude.
