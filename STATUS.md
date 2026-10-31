# Build status

Updated 2026-10-31. The [plan](docs/) is the source of truth; this maps it to code. Phase-by-phase detail: [04 Roadmap § Build progress](docs/04-roadmap.md#build-progress-updated-2026-10-29).

**Honest summary:** everything that does not need a Claude key or a hosted server is **built, tested and running locally** — full-site scans in a real browser, **testing behind a login with saved test accounts**, **every form tested case by case** (sending only with the owner's tick), reports, monitoring with alerts, share links, exports, a CI command and an MCP server, and **accounts** (sign-up with email confirmation, sign-in with a wrong-password lock, each organization seeing only its own, API keys for the CLI, CI and MCP, **plans with monthly limits** and the AI allowance ledger, **teams** with invitations and roles). **Crash-proof by design** (review of 2026-10-30): the API and the scan worker run as separate processes that restart themselves; a scan that crashes the worker twice, or runs past its time limit, ends failed with the reason instead of looping or hanging; no browser, network or database hiccup inside a scan can stop a process. Gate (Node 22, Playwright 1.62.1): 28 projects typecheck, 665 tests pass (+1 WebKit case that runs in CI), boundaries OK. What is missing is the **AI flow agent** (checkout, sign-up and plain-English feature tests), which needs the key, and **hosting** (billing, real email, isolated gatekeeper, real IPs).

## What a scan does today

1. **Gatekeeper** — URL validation, private-address block, reachability, bot-wall / CAPTCHA detection.
2. **Discover every page** — robots.txt (ProovBot group, opt-out honoured), sitemaps, links; route templates; representatives.
3. **Profile** — site type P1–P4, platform, frameworks, payments seen, languages / RTL.
4. **Site checks** — TLS + expiry, http→https, soft-404, robots, sitemap, favicon, broken internal/external links, security headers, AI crawlers shut out by robots.txt, `/llms.txt`.
4b. **Logged-in area** (verified sites with saved test logins) — logs in as each role, finds the pages only that account sees in a real browser, never opens log-out or cancel/delete links.
5. **Page pass** — public and logged-in pages, 3 at a time, each in its own browser (logged-in pages reuse the saved session and log in again if the site ends it); *full* browser pass on key pages (axe WCAG 2.2 AA, Arabic contrast, lab Core Web Vitals, responsive on 11 screen sizes, console/network errors, mixed content, element screenshots; on verified domains: dead clicks, **errors after a click** (a failure message or the site's server failing), and **list search** — the page's own search box searched for a word from one of its rows; on every full page: **text drawn over text** (phone, tablet, desktop), a **loading indicator that never goes away**, a page that **will not scroll** or jumps back to the top, a page the **Back button** cannot leave) and a *light* browser pass with phone + desktop screenshots on every other page. On every page: front-end libraries and their versions, matched against published advisories (Retire.js data). Per-page deadline, one retry, failed checks listed as untested.
5b. **Other engines** (Deep, or ticked) — the key pages again in Safari's engine (WebKit, as an iPhone) and Firefox: script errors, failed requests, pages that do not load, overflow, **buttons, links and fields Chrome shows that the engine does not** (for review), that engine's screenshot.
5b2. **Visitor settings** — the home page and two key pages again in dark mode (contrast that fails only in dark), with "reduce motion" on (animations that ignore it), as a mid-range phone on 4G (main content over 4 s), and as a visitor in Saudi Arabia (Arabic settings, Riyadh time: pages that fail, "NaN" or "Invalid Date" shown, script errors — only with Saudi settings; dates that switch to Hijri).
5b3. **Consent and trackers** — the home page as a first-time visitor: trackers and tracking cookies before any choice, the cookie banner, the privacy-policy link.
5b4. **Third-party outage** — the home page and one key page again with each third-party script host cut off: pages that stop working without one; render-blocking third-party scripts.
5c. **Forms** — every distinct form on the tested pages, public and logged in (also app screens without a `<form>` and dialogs behind "Add …"): empty, only required, spaces only, wrong values one field at a time, a file of the wrong type where an upload limits types, Arabic + emoji + quotes, complete entry; with sending on, the saved entries are **read back** where the site shows them (text that came back changed, an entry missing at its own address). Nothing leaves the browser unless the verified owner ticked *Submit forms with test data*; then the correct entries and at most two wrong ones per form are sent. Login, payment, sign-up / password and CAPTCHA forms are never submitted. *Delete test records* removes what it can prove is Proov's and lists the rest. Two opt-in checkboxes: **Several users saving at once** (staging / test scans: a new entry from 5 sessions released together, the same entry in a row, a double click — duplicates, failures only under parallel saves, double saves) and **Check rate limits** (15 wrong logins with a made-up account, 6 password-reset requests — login and reset forms with no limit).
5c2. **Recorded flows** — every journey the owner recorded (Sites → Flows) is replayed in a fresh browser, as a visitor or a saved test account; a step that fails twice is a bug; writes follow the form-sending permission.
5d. **API** — every call the pages made to the site's own API: endpoint inventory (statuses, timing, answer structure — never values) and passive checks: slow endpoints, error answers that show internals, secret fields, credentials in addresses, answers that changed since the last scan. On verified sites, the site's own API description (OpenAPI / Swagger, JSON or YAML) is found and every documented read it can fill is called once without a login: endpoints that should need a login and do not, server errors, answers that do not match the description.
5e. **Many users at once** (ticked, verified sites) — each test account logs in several times together, then every session loads the key pages and repeats the site's own API reads at the same time: logins that fail together, sessions that end each other, pages and endpoints that fail or slow down only under parallel use, 429 refusals. Reads only, capped, stops early.
6. **Group + verify** — same issue across pages = one finding; weak oracles and under-reproduced results go to *Needs review*.
7. **History** — new / existing / fixed / came back vs the last scan; recurring-issue library; **"not a bug here" lessons** — a rule people keep marking "Not a bug" on one platform or kind of site is shown there under Needs review, with the counts.
8. **Verdict in code** against the go-live checklist; scores per area; coverage + not-covered; customer to-dos.
8b. **Since the last scan** — every page's phone and desktop screenshots compared with the previous scan: share changed and a picture marking it.
8c. **Recording** — each page with a confirmed bug is loaded once more with a video and a Playwright trace, attached to its bugs.
9. **Store** — Postgres + object storage; reports in Arabic and English, developer and owner, HTML and PDF.

## Packages and apps

| | What it does | Tests |
|---|---|---|
| `packages/core` | Enums, Finding schema + validator, `computeVerdict`, score, inbox addresses, **plans and their limits** | 24 |
| `packages/safety` | SSRF guard, default-deny production writes, action guard, caps, logged-in guard (log-out / cancel / delete links), on-site check for site secrets | 26 |
| `packages/auth-kit` | Credentials vault (envelope encryption), test inbox (Mailpit / in-memory; reads codes and sign-in links) + AI-free login executor (one page, two step, dialog, script-only, **authenticator-app codes**, **codes and links by email**, link-only sign-in, pasted sessions for Google / Microsoft sign-in; names CAPTCHA and SMS codes) | 45 |
| `packages/config` | One env reader (zod); refuses unsafe production settings (dev share secret, dev vault key, dev trust) | 7 |
| `packages/db` | Schema, 25 migrations (row-level security on every customer table), monthly usage ledger, Postgres job queue (heartbeat), migrate helpers | 4 |
| `packages/storage` | S3 (SeaweedFS locally / Spaces later) or folder, traversal-safe keys, retries, never caches a failure, delete | 10 |
| `packages/gatekeeper` | First-contact checks | 7 |
| `packages/experience` | Learning from bug reports at any scale, AI-free part: plainly-not-a-bug filter, exact and near duplicates (SimHash in bands, one pass), groups ranked by what a new check would win, the person's audit sample and the 95% bar a batch must pass; `pnpm --filter @proov/experience learn` | 9 |
| `packages/crawler` | robots (RFC 9309 groups, ProovBot opt-out, AI crawlers shut out), sitemaps, kind-balanced BFS, templates; pluggable page loader for logged-in discovery | 11 |
| `packages/profiler` | P1–P4, platform, payments, locales | 5 |
| `packages/detectors` | HTML detectors: SEO (incl. structured data that does not parse or shows another price), content, RTL/bidi, forms, headers, hygiene, compromise | 25 |
| `packages/browser` | Playwright session (+ **form finder and case runner**: fields, required marks, dialogs, nothing sent without permission) for Chromium, WebKit (Safari) and Firefox (logged-in contexts with the session guard, site headers on the site only), axe, Arabic contrast, perf, responsive on 11 screens, screenshots, dead clicks, deadlines; site API capture, visitor settings (dark, reduce motion, 4G, a visitor in Saudi Arabia), consent and trackers, third-party outages, front-end libraries against published advisories, video + trace | 48 (+1 WebKit case, run in CI) |
| `packages/report` | Developer + owner reports, AR/EN, escaped, to-dos, counter-arguments, Arabic finding titles and details | 221 |
| `packages/pipeline` | The scan, **form testing** (cases, judging, session renewal, end-to-end test), saved logins + logged-in sessions, plan preview, exports, monitors, share links + **bug zoo end-to-end gate** (incl. storage-down run) + **logged-in end-to-end test** (session expiry, log-out / cancel traps, password never stored readable) + **protected-site end-to-end test** (firewall wall, staging password, Google-only dashboard, no secret to third parties) + **engines end-to-end test** (Firefox / Safari-only failures) + issue sending (one issue per problem) + CSV + **visual change end-to-end test** + cleanup, many users at once, recorded flows, Playwright export end-to-end tests | 108 |
| `packages/notify` | SMTP email, Slack webhooks and Microsoft Teams Workflows webhooks (Adaptive Card; only Slack and Microsoft Power Platform addresses accepted) | 6 |
| `packages/trackers` | GitHub Issues, Jira Cloud and Linear clients: check a token, create an issue (Jira's document format), reopen or comment on a closed issue whose problem is found again, plain-language errors (a rate limit says when to try again) | 12 |
| `packages/client` | API client for CLI + MCP (sends `PROOV_API_KEY`), presets (Deep adds Safari + Firefox), CI gate | 6 |
| `packages/replay` | Record a flow by clicking (locator chain per step, passwords never recorded) and replay it (writes follow the scan's permission; delete / cancel / log-out never pressed) | 7 |
| `packages/api-testing` | API inventory (endpoint templates, timing, structure) + passive API checks and structure changes between scans + the site's API description (OpenAPI / Swagger, JSON or YAML) held against its documented reads | 12 |
| `packages/verify`, `inputs`, `ai-gateway`, `tokens` | Ownership rules, ISTQB inputs, AI gateway (stub until key; every call checked against the scan's budget and the month's allowance), design tokens | 8 / 6 / 15 / 3 |
| `apps/web` | The dashboard (React + Vite, black, token-driven, **English and Arabic (RTL)**): live run canvas, verdict-first report, findings split view with evidence dock, test logins per site, Ctrl/⌘+K | 17 |
| `apps/api` | Fastify API (serves `apps/web`), embedded worker + monitor scheduler; **accounts** (sign-up, email confirmation, sign-in lock, password reset), every route inside the caller's organization, API keys, plan limits and usage, teams (`app.ts`, `auth.ts`, `routes/auth.ts`, `routes/keys.ts`, `routes/team.ts`) | 19 |
| `apps/worker` | Queue worker + scheduler; one-off `scan` command writing reports to `out/` | — |
| `apps/cli` | `proov ci` (exit codes, JUnit, JSON, `--baseline --new-only --summary` for pull-request previews) and `proov preview` | 8 |
| `apps/mcp` | MCP server: start_scan, wait_for_scan, get_scan, list_findings, get_fix_prompt, preview_plan, list_scans, list_monitors, create_monitor, pause_monitor, run_monitor, list_flows, run_flow, get_evidence (the screenshot as an image) | 5 |

## Still to build

| Area | Needs | Plan ref |
|---|---|---|
| Agent flow pass (signup, checkout, journeys across pages; feature-test mode) — password login and single-form testing are built | Claude key | 04 Phase 2a / 2b |
| Site brief, prompt-injection stripping, plain-language summaries | Claude key | 04 Phase 1 |
| Hosted test inbox (MX for inbox.proovqa.com + inbound-mail service — the code is built); SMS codes (only if Salla needs them); payments profiles | Mail on proovqa.com, Salla answers, staging sites | 04 Phase 2a / 2b |
| Isolated gatekeeper service, parser service | Hosting | 02 § Gatekeeper |
| Billing, marketing site, status page; CAPTCHA, passkeys and required two-step (06 § C10) — sign-in, organizations, API keys, plan limits and teams are built (04 § Accounts) | billing: hosting + payments account; CAPTCHA: the hosted domain | 04 § Accounts, Phase 1 |
| A GitHub App (status checks without a workflow file) — `proov ci --baseline --new-only --summary` and the preview workflow are built | Hosted API | 04 Phase 4 |

## Moving to the server (later)

DigitalOcean Frankfurt: managed Postgres, Spaces (S3), containers for api / worker, each restarted by the platform whenever it exits (the queue hands an interrupted scan to the next worker; a scan that stops a worker twice ends failed); secrets in the platform's secret store; `NODE_ENV=production` makes config refuse dev trust and the default share secret. Everything runs from the same `docker-compose`-tested code.
