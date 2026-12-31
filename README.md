# Proov

![Proov reviewing a finished scan](docs/media/demo.gif)

<sub>A real scan of academybugs.com, a public site built with deliberate bugs for testers to practice on.</sub>

Proov tests a website or web app the way a senior QA engineer would, and reports **only bugs it can prove are real**. You give it a URL. It crawls the site, signs in like a real user, fills every form case by case, walks the app's main tasks with an AI agent, and returns a report where every finding comes with a screenshot, a video and the exact steps to reproduce it.

## What it does

- **Full-site scans**: public pages and the pages behind a login, on 11 screen sizes, in Chromium, with WebKit (Safari's engine) and Firefox re-checking key pages.
- **AI journeys**: Claude plans and walks the app's real business tasks, asks the owner what only they know (which organization to test in, which actions are safe), and never writes outside the organization it was given.
- **Forms and API**: every form tested case by case; the site's REST and GraphQL API tested with writes held to an allowlist.
- **Proof, not guesses**: a finding is re-checked on the live page before it is reported, so false alarms stay out of the report.
- **Checks beyond functionality**: accessibility (axe), Arabic and RTL layout, performance on a slow phone, consent and trackers, third-party outages.
- **Outputs**: a dashboard and reports in English and Arabic, monitoring, pull-request previews, a Playwright test download and an MCP server for AI tools.

## Screenshots

**Scan summary**: the go-live verdict, score, bugs by severity, and what to fix first.

![Scan summary](docs/media/scan-summary.png)

**Finding detail**: how it was verified, how to fix it, and the steps to see it.

![Finding detail](docs/media/finding-detail.png)

## Tech stack

| Area | Tools |
|---|---|
| Language | TypeScript (Node 20+), pnpm monorepo |
| Backend | Fastify API and a separate scan worker |
| Browser automation | Playwright (Chromium, WebKit, Firefox), axe-core |
| AI | Claude through the Anthropic SDK, with a cost-controlled gateway and a filter that keeps secrets from the model |
| Data | PostgreSQL with Drizzle ORM, S3-compatible storage |
| Frontend | React 18 and Vite |
| Quality | Vitest unit and end-to-end tests, a bug zoo of known-broken sites, package-boundary checks, GitHub Actions |

## Layout

- `apps/` — `api` (server and dashboard host), `worker` (runs scans), `web` (dashboard), `cli`, `mcp`, `marketing` (website).
- `packages/` — one package per concern: `crawler`, `browser`, `pipeline` (the scan), `detectors`, `api-testing`, `ai-gateway`, `safety`, `report`, `db`, `storage` and more.
- `bugzoo/` — sites with known bugs, used to measure what Proov catches.

## Run it

```bash
pnpm install
pnpm dev
```

The dashboard opens on http://localhost:3001. Full steps and settings: [RUNNING.md](RUNNING.md). Design and method: [architecture](docs/02-architecture.md), [testing rulebook](docs/03-rulebook.md), [security](docs/06-security.md).

## Tests

```bash
pnpm -r typecheck
pnpm -r test
```
