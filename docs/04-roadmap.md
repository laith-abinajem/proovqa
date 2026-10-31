# 04 — Roadmap, quality measurement and risks

Status: draft · 2026-10-27 · Built by the founder (solo) + Claude. Durations are estimates, not commitments.

## Contents

- [Build order](#build-order)
- [Phase 0 — Foundations](#phase-0--foundations-weeks-12)
- [Phase 1 — Quick Scan](#phase-1--quick-scan-weeks-36)
- [Phase 2 — Audit (2a core, 2b complete)](#phase-2--audit)
- [Phase 3 — Monitor](#phase-3--monitor-months-46)
- [Phase 4 — CI gate and depth](#phase-4--ci-gate-and-depth-months-69)
- [Phase 5 — Scale and regulated buyers](#phase-5--scale-and-regulated-buyers-later)
- [Quality measurement](#quality-measurement)
- [Who does what](#who-does-what)
- [Risks](#risks)
- [Decision log](#decision-log)

## Build order

Trust first, region second, scale third. Sell from Phase 1 — never build more than one phase ahead of paying customers.

**Phases are the only timeline.** Older wording maps as: MVP = Phases 0–2 · "v1" = Phases 3–4 · "v2" = Phase 5.

| Phase | Ships | Sells | Exit criterion |
|---|---|---|---|
| 0 Foundations | Repo, data model (incl. consent, verification, gatekeeper tables), runner, safety core, bug zoo v0 | — | A scan job runs end to end on the bug zoo and stores results; canary-secret and network-guard tests green |
| 1 Quick Scan | Gatekeeper, profiler, inventory, light + full detectors, RTL v1, injection detector, two-file report | Free scans as outreach | 30 real sites scanned; detector precision measured; no security details leak to unverified requesters |
| 2a Audit core | Auth kit (incl. roles), page pass deep, flow pass, verification gate, review console, safe mode + permissions + caps, WebKit, verdict | First paid pilots (P1/P2 sites) | ≥ 3 paid pilots; real-set precision ≥ 90% |
| 2b Audit complete | Site brief confirm, active API, payments profile, re-test, platform verification apps, white-label owner PDF, mutations | Paid audits incl. P3/P4 | Cost per audit known per profile; first agency client |
| 3 Monitor | Flow recording → Playwright replay, history diff, schedules, alerts, exports | Subscriptions | ≥ 3 paying monitors; replay runs with zero AI on green |
| 4 CI gate & depth | Feature test wired into PRs/preview URLs, more payments, SMS OTP, Firefox, cross-role authz, specs, Figma | Higher plans / feature-test subscriptions | First SaaS customer using feature test in CI |
| 5 Scale | Managed tier, SOC 2, multi-region, self-hosted runner + inference, mobile | Enterprise/government | First regulated deal |

## Phase 0 — Foundations (weeks 1–2)

- Monorepo (TypeScript, pnpm), lint, test, CI.
- Postgres schema for the [data model](02-architecture.md#data-model) (incl. `consent_record`, `domain_verification`, `gatekeeper_check`); Postgres job queue.
- Worker: Playwright in Docker, one fresh context per job, video/trace/HAR capture to object storage.
- Domain verification (DNS TXT / meta in root head / exact file path), re-check before every active scan, scope rules, HTTPS-valid-cert requirement.
- Verdict function in `core` (pure code) with tests.
- **Global-ready core:** organisation region, locale config, packs folder, report language setting — nothing hard-codes Arabic, English, a currency or a region.
- Safety layer core: action guard + **network guard default-deny for writes on production** + submission caps, with tests (icon-only buttons, API-only buttons, GraphQL mutations).
- AI gateway skeleton: model routing, prompt caching, response cache, budget ledger, redaction.
- **Bug zoo v0** (see [Quality measurement](#quality-measurement)): one small seeded site.
- Finding schema + validator (the "rules enforced in code").
- Package boundaries enforced in CI ([code structure](02-architecture.md#code-structure)).
- `packages/tokens` + `packages/ui` skeleton with lint rules ([design system](05-design-system.md)).
- Business protection basics ([07](07-legal-and-resilience.md#phase-plan)): hardware keys, registrar lock, separate scanner domain, spending limits + alerts, kill switch, backups.

### Build progress (updated 2026-10-29)

Reviewed against the plan after each milestone; the plan stays the source of truth. Gate today (2026-10-30): **27 workspace projects typecheck, 505 tests pass (+1 WebKit case that runs in CI), package boundaries OK** (`pnpm -r typecheck && pnpm -r test && pnpm boundaries`; CI runs the same with Postgres + Chromium).

**Phase 0 — done** (exit criterion met: a scan runs end to end on the bug zoo and stores results).

| Item | Status | Where |
|---|---|---|
| Monorepo (pnpm, strict TS, vitest), CI, package boundaries | ✅ | root, `.github/workflows/ci.yml` (Postgres service + Chromium), `scripts/check-boundaries.mjs` |
| `core` (enums, Finding schema + validator, `computeVerdict`) | ✅ | `packages/core` |
| `safety` (SSRF, default-deny prod writes, GraphQL mutations, action guard, caps) | ✅ | `packages/safety` |
| `db` (schema, 3 migrations, **own Postgres queue** with `SKIP LOCKED` + heartbeat + stale reclaim) | ✅ | `packages/db` |
| `ai-gateway` (redaction, budget ledger, AI-off, stub) | ✅ | `packages/ai-gateway` |
| `tokens`, `config` (one env reader; refuses unsafe prod settings) | ✅ | `packages/tokens`, `packages/config` |
| Domain verification (meta / file / DNS, re-check, HTTPS gate) — logic + API | ✅ | `packages/verify`, `apps/api` |
| Local Docker stack: Postgres, **SeaweedFS (S3)**, Mailpit | ✅ | `docker-compose.yml`, [RUNNING.md](../../RUNNING.md) |
| Bug zoo v0 + **end-to-end regression gate** (every planted bug caught, every clean trap silent, clean page stays clean) | ✅ | `bugzoo/p1-small`, `packages/pipeline/src/bugzoo.e2e.test.ts` |
| Agent flow pass (crawl + explore + verify) | ⬜ needs AI key | Phase 2a |
| Business protection basics (keys, domains, spend caps, kill switch) | ⬜ founder ops | — |

**Phase 1 — mostly built early** (everything that needs no AI key):

| Item | Status | Where |
|---|---|---|
| Gatekeeper (URL validation, DNS → private IP block, reachability, bot wall / CAPTCHA) | ✅ (in-process; isolated service later) | `packages/gatekeeper` |
| Profiler (P1–P4, platform, frameworks, payments, locales/RTL) | ✅ | `packages/profiler` |
| Page inventory (robots incl. ProovBot group + opt-out, sitemaps, BFS links, templates, representatives) | ✅ | `packages/crawler` |
| Page pass: **full** browser pass on key pages, **light browser pass with screenshots on every other page** | ✅ | `packages/browser`, `packages/pipeline` |
| L0 detectors: axe (WCAG 2.2 AA) + **own Arabic/non-Latin contrast**, perf (lab CWV), responsive, console/network, SEO, content, RTL + bidi, forms, headers, hygiene, compromise, broken links, TLS, soft-404 | ✅ | `packages/detectors`, `packages/browser`, `packages/pipeline/src/site-checks.ts` |
| Dead-click detection (verified domains only, write-guarded, time-budgeted) | ✅ | `packages/browser/src/exercise.ts` |
| Robustness: per-page deadline (150 s full / 45 s light), wedged-browser restart, one retry on load failure, failed checks listed as **untested**, never passed | ✅ | `packages/browser/src/index.ts`, `packages/pipeline/src/scan.ts` |
| Unverified requesters see a count of security issues, not details | ✅ | `apps/api` |
| Reports: developer + owner, AR/EN, HTML + PDF, scores, checklist, coverage, not-covered, fix hint, **why-it-might-not-be-a-bug**, **what we need from you** | ✅ | `packages/report`, `packages/pipeline` |
| History (new / existing / fixed / came back) + recurring-issue library (counts) | ✅ | `packages/pipeline/src/history.ts`, `issue_patterns` |
| Local dashboard: presets, **plan preview with estimate**, live progress, findings with screenshots + review actions, page gallery, projects + verification, monitors, share, exports | ✅ | `apps/api/public/dashboard.html` |
| Bot identity page | ✅ | `/bot` |
| Lighthouse | ⬜ replaced for now by own lab Core Web Vitals (PerformanceObserver); revisit | `packages/browser/src/perf.ts` |
| Prompt-injection stripping, site brief v0, passive API contract snapshot | ⬜ need the AI layer / Phase 1 rest | — |
| Marketing site, signup, email verification + CAPTCHA, status page | ⬜ with hosting | — |

**Built early from later phases** (competitor features that need no AI key — see [competitor synthesis](research/competitors/README.md)):

| Item | Planned for | Where |
|---|---|---|
| Scheduled monitoring, Slack/Teams/email alerts **only on changes** (Teams added 2026-10-30: Workflows webhooks — Office 365 connector webhooks were retired in May 2026) | Phase 3 | `packages/pipeline/src/monitor.ts`, `apps/api/src/routes/monitors.ts` |
| Exports: JSON, JUnit, Markdown issue per finding, fix prompts, signed evidence zip | Phase 3 | `packages/pipeline/src/exports.ts` |
| CI command with exit codes + JUnit (`proov ci`) | Phase 4 | `apps/cli`, `packages/client` |
| MCP server for coding agents | Phase 4 | `apps/mcp` |
| Expiring, revocable share links (no security details) | — (new) | `packages/pipeline/src/share.ts` |
| **Visual change since the last scan**: each page's phone and desktop screenshots compared pixel by pixel with the site's previous scan (anti-aliasing ignored); the share changed per size and a picture marking the change are stored with the page and shown as Before / Now / What changed. Information, not findings — a page may change on purpose | Phase 3 (re-test) | `packages/pipeline/src/visual.ts`, step 8 of `scan.ts`, `apps/web/src/components/PageDrawer.tsx` |
| **Issue trackers + CSV**: send a verified finding to GitHub Issues, GitLab Issues (gitlab.com or the team's own GitLab, built 2026-10-31), Jira (Cloud) or Linear with the site's own token — one finding at a time, only when a person clicks its button (no bulk send, nothing automatic; founder 2026-10-30) (sealed, checked before saving); one issue per problem and repository (by fingerprint and target), so later scans link to the same issue and a site that switches repository starts fresh there; *Send again* on a finding whose issue the team closed reopens it with a comment (GitHub, GitLab) or adds a comment (Jira, Linear); everything the site wrote is made inert (no @mentions, #references, links, images or HTML from the page); findings that are not proven say so and are labelled; hidden security details are never sent. CSV of findings for spreadsheets and CSV imports, formula-safe and Excel-readable in Arabic | Phase 3 | `packages/trackers`, `packages/pipeline/src/issues.ts`, `apps/api/src/routes/trackers.ts`, `exportCsv` in `packages/pipeline/src/exports.ts` |
| **Other browser engines**: the key pages re-checked in Safari's engine (WebKit, as an iPhone) and Firefox — on in Deep, a toggle otherwise; engine-only script errors and pages that do not load become findings ("Seen only in …, not in Chrome"); that engine's screenshot is kept per page | Phase 2a | `packages/browser/src/session.ts` (`Engine`), `packages/pipeline/src/scan.ts` (step 4b), `packages/pipeline/src/engines.e2e.test.ts` |
| **Auth kit, part 1: testing behind a login** — saved test logins per role (encrypted vault), AI-free login executor (one-page, two-step, dialog and script-only forms; **authenticator-app codes (TOTP)** from a saved setup key, **codes and sign-in links by email** to a Proov inbox address per login, sign-in by link only, **pasted sessions for Google / Microsoft-only sign-in**; names CAPTCHA and SMS codes instead of guessing), **site access**: firewall bypass header and staging password, sent to the site's own hosts only, logged-in discovery in a real browser, session reuse with automatic re-login, logged-in safety guard, "Test login" with a screenshot of what Proov sees | Phase 2a | `packages/auth-kit`, `packages/pipeline/src/logins.ts`, `packages/pipeline/src/role-session.ts`, `apps/api/src/routes/logins.ts`, `apps/web/src/components/Logins.tsx` |
| **Visitor settings: dark mode, reduce motion, a phone on 4G** — the home page and two key pages again in dark mode (contrast checked only where it fails in dark and not in light, with the element's picture), with "reduce motion" on (animations that keep running over 5 s or forever), and as a mid-range phone on 4G (Chromium throttling: 150 ms, 1.6 Mbps, 4× CPU — main content over 4 s, measured twice before it is a bug) | competitor re-check (QA.tech presets, QA Wolf network presets) | `packages/browser/src/conditions.ts`, scan step 4b2 |
| **The site's API description as the oracle** — on verified sites, the OpenAPI 3 / Swagger 2 description (JSON or YAML) found at the usual addresses; every documented GET Proov can fill from the description's own examples is called once, read-only, without a login, at most 25: endpoints that should need a login and answer data without one, documented reads that fail with a server error twice, answers that do not match the documented structure; the API tab lists what was called and what was not, with why (03 § 12) | competitor re-check gap P2 "API testing — spec-based" (QA.tech API agent, TestSprite backend testing) | `packages/api-testing/src/openapi.ts`, scan step 4d1 |
| **MCP: a finding's evidence and its issue** — `get_evidence` (what Proov saw, the steps, how often it was reproduced, the screenshot as an MCP image, video and trace links) and, for opening an issue, the finding's link where a person presses *Send* (`send_to_tracker` was removed on 2026-10-30: tickets come only from a person's click, and page text could steer an agent into calling it). Site text in MCP results is fenced as evidence with a random tag | competitor re-check gap P1 "richer MCP" (QA.tech screenshots and logs over MCP, QA Wolf MCP issues) | `apps/mcp/src/server.ts`, `packages/client` |
| **Front-end libraries with published advisories** — on every tested page, the version each library reports about itself (jQuery, Bootstrap, AngularJS, Lodash, Moment.js, Vue, DOMPurify, TinyMCE, Next.js and 24 more) and versions in script addresses, matched against Retire.js's advisory data (vendored, refreshed by `scripts/update-library-advisories.mjs`); one finding per library version; all libraries seen are listed on the Coverage tab | competitor re-check gap P1 "vulnerable JS components" (Testers.ai's OWASP specialist) | `packages/browser/src/libraries.ts`, page pass |
| **A visitor in Saudi Arabia** — the same pages as a visitor with Arabic (Saudi Arabia) settings in Riyadh time, compared with English settings: a page that does not open, "NaN" / "Invalid Date" / "ليس رقم" shown, script errors — each only with Saudi settings and seen on two visits; dates that switch to Hijri as an observation (03 § 8b) | competitor re-check gap P1 "locale, timezone and country emulation" (they emulate; Proov judges the result) | `packages/browser/src/conditions.ts`, scan step 4b2 |
| **Consent and trackers** — the home page as a first-time visitor who clicked nothing: which trackers send data (Google Analytics, Ads, Meta, TikTok, Snap, LinkedIn, X, Clarity, Bing, Hotjar, Pinterest, Yandex) and which tracking cookies are set before any choice, which consent platform or cookie notice the site shows, and whether it links a privacy policy. A banner while tracking already runs is a bug (the site contradicts itself); tracking with no banner is for review (depends on the market's law); Google consent mode with storage denied counts as waiting. New *privacy* category (scored under Security, not hidden from unverified requesters) | competitor re-check (Testers.ai privacy / GDPR testers) | `packages/browser/src/privacy.ts`, scan step 4b3, migration 0011 |
| **AI-search readiness + structured data** — JSON-LD that does not parse (search engines and AI assistants ignore it: bug); a product price in the structured data that the page never shows (Arabic digits, decimal commas and thousands separators understood: for review); robots.txt groups that shut well-known AI crawlers out of the whole site (observation — fine if intended); whether `/llms.txt` exists (recorded, not judged) | competitor re-check (Testers.ai `/carbon-geo`) | `packages/detectors/src/seo.ts`, `packages/pipeline/src/site-checks.ts`, `packages/crawler/src/robots.ts` |
| **Page speed against the site's own past** — each fully tested page compared with the median of the same page in up to three earlier scans: slower than usual (LCP up by half and over 1 s) and much heavier (weight up by half and over 500 KB) — observations only, as one lab run never makes a regression (rulebook § 7) | competitor re-check (QA Wolf performance regression) | `packages/pipeline/src/speed-history.ts` |
| **Playwright project download** — *Export → Playwright tests*: `package.json` (Playwright 1.62, axe 4.10), config with `BASE_URL`, a smoke test per tested public page, a regression test per open bug Proov can check in code (title, description, h1, axe rule, failing resource, script error, sideways scroll at 360 px) and `test.fixme` with the steps for the rest; logged-in pages in their own file, run once the developer saves that account's session (never committed). Proven end to end: the generated project's bug tests fail on the bugs and pass after the fix | Phase 3 (pulled forward) | `packages/pipeline/src/playwright-export.ts` |
| **When a third party is down** — the home page and one key page loaded again with each third-party script host cut off in turn (up to 6): a page that keeps under 40 % of its text or controls depends on that host to work (for review — it may be the platform itself); third-party scripts in the head without async / defer are noted (a slow host leaves the page blank) | competitor re-check ("no one offers this for a whole site") | `packages/browser/src/resilience.ts`, scan step 4b4 |
| **Arabic dashboard** — every screen in Arabic and English (switch in the side bar), right to left with the Arabic font; about 950 texts translated side by side with the English; server text keeps its own direction; addresses never reversed. Finding titles and fix hints in Arabic for every rule (dashboard and Arabic reports), and finding details in Arabic in the dashboard (added 2026-10-30), with code, addresses and quoted text isolated so they keep their order | 05 design system ("Still to do: Arabic UI") | `apps/web/src/i18n.tsx`, every screen |
| **Coverage map** — the Coverage tab gains a site map (pages as a tree by address, coloured by result, full / light / logged-in, finding counts) and the new facts (AI crawlers, llms.txt, dark mode, 4G, banner and trackers, API endpoints) | Phase 1 report ("coverage map") | `apps/web/src/components/SiteMap.tsx` |
| **Pull-request previews** — `proov ci <preview> --baseline <production> --new-only --summary proov.md`: compares with production's latest scan (bugs matched across hosts by rule + problem), fails only on bugs the change introduced, writes a Markdown PR comment (new, fixed, already there); Integrations shows a GitHub workflow that runs on every preview deployment and keeps one comment on the PR | Phase 4 (pulled forward; competitor re-check P1) | `packages/client`, `apps/cli` |
| **Status badge** — `GET /api/projects/:id/badge.svg`: the latest finished scan's verdict and grade (nothing else); Sites → *Badge* copies the Markdown for a README | competitor re-check (QA.tech status badges) | `apps/api/src/server.ts` |
| **Record a flow, replay it in every scan** — Sites → *Flows*: the owner clicks through a journey in a browser Proov drives (shown live in the dashboard; typing, Enter / Tab / Esc, dropdowns, "check this text is shown", undo); each step keeps a locator chain (role + name, test id, label, placeholder, text, CSS). Every scan replays each flow in a fresh browser (as a visitor or logged in as a saved test account); a step that fails twice is a bug (S2) with the page's picture; a step that needed to save something while sending was off is "stopped", not a bug. Passwords are never recorded, delete / cancel / log-out steps are never replayed, recordings stay on the site, verified owners only. Flows also go into the Playwright download (each step as Playwright code with the most stable locator) and the MCP server (`list_flows`, `run_flow`) | competitor re-check P1 (QA Wolf record-a-flow, 2026-10-28); 02 § Record and replay | `packages/replay`, `packages/pipeline/src/flows.ts`, `apps/api/src/routes/flows.ts`, `apps/web/src/components/Flows.tsx` |
| **Test-record cleanup** — every accepted entry a form sent is written to a ledger on its form report (the record's own address when the answer gave one, and what Proov typed). *Delete test records* deletes only records whose address names one record on the site, after reading each back and finding Proov's test data (as typed, or escaped in JSON / HTML), with the same account; everything else is listed with what to look for | Phase 2a | `packages/pipeline/src/cleanup.ts`, Forms tab |
| **Video + Playwright trace for confirmed bugs** — each page with a confirmed bug (worst first, at most 8 per scan) is loaded once more with a video and a trace (screenshots, DOM snapshots, network); both are evidence on every bug of that page — watch it in the finding, or open the trace at trace.playwright.dev | Phase 0 plan ("video/trace capture") | `packages/browser/src/evidence.ts`, scan step 8b |
| **Many users at once** (concurrency test, opt-in, verified owners) — each test account logs in several times at the same time (plain password logins really in parallel; two-step / email-code / pasted-session accounts share one login), every session is checked still logged in, then all sessions load the key pages and repeat the site's own GET API calls together in short bursts after a one-user baseline. Findings: logins that fail together (review), logging in again ends the other sessions (observation), worked alone but fails together (bug from two failures), slows down sharply together (observation), refuses with 429 (observation). Reads only, hard caps per environment, stops early when the site starts failing or refusing. *Many users* tab per scan | — (new; founder 2026-10-29) | `packages/pipeline/src/concurrency.ts`, `apps/web/src/components/LoadTab.tsx` |
| **API inventory + passive API checks** — every fetch / XHR call the tested pages make to the site becomes one endpoint (method + address template, ids replaced): calls, statuses, median and p95 time, pages, test accounts, and the answer's JSON structure (field names and types only). Findings with no extra request: slow endpoint (over 1 s reads / 2 s writes — our threshold, so review or observation, never a bug), error answers that show internals (stack trace, database error, server paths), secret fields in an answer (names only), credentials in an address, and an answer whose structure changed since the last scan (for review). Each finding carries a redacted `curl` line. API tab per scan | Phase 1 | `packages/browser/src/api-capture.ts`, `packages/api-testing`, `apps/web/src/components/ApiTab.tsx` |
| **Form testing, case by case** — every distinct form on the tested pages, public and logged in, including app screens without a `<form>` tag and forms that open behind an "Add …" button: empty form, only the required fields, spaces only, up to 8 wrong values from the input engine (one field at a time, every other field correct), Arabic + emoji + quotes, the complete correct entry. Each case on a fresh load; marked fields, error messages, server status, script errors and page changes judged into bugs (server fails, wrong entry saved, no error shown, button does nothing, optional field demanded) or "needs review". **Submit forms with test data** (verified owner, any environment) sends the correct entries and at most two wrong entries per form; without it nothing a form sends leaves the browser (site, form services on other hosts, analytics). Login, payment, sign-up / password, CAPTCHA forms and delete / cancel / log-out buttons are never submitted; phone numbers only from the range reserved for fiction; a session the site ends mid-form is renewed. Forms tab per scan with every case, what was sent and a picture after the correct entry | Phase 2a | `packages/browser/src/forms.ts`, `packages/pipeline/src/forms.ts`, `apps/web/src/components/FormsTab.tsx` |

**Review notes.**
- *2026-10-28:* the first end-to-end scan surfaced a verdict bug (non-blocking failures did not give "Ready with risks"); fixed `computeVerdict` + tests.
- *2026-10-29:* scanning a real 41-page site found five problems in Proov itself, all fixed with tests: (1) the Arabic contrast check silently failed under the dev runner (esbuild `__name` helper leaked into the page) — every in-page function now goes through `inPage()`, enforced by a source-scan test; (2) one slow page could stall a whole scan — per-page deadlines + browser restart; (3) Cloudflare Turnstile's normal 401 probe was reported as a bug — known bot-check endpoints ignored, resources grouped by URL without one-time tokens; (4) `noindex` on sign-up pages blocked the verdict — only the home page is a blocker now; (5) light pages had no screenshots — light browser pass. Long scans could also be reclaimed by a second worker — job heartbeat added. Result on the same site: verdict changed from a false "Not ready" to the correct "Ready with risks", screenshots on 35 of 39 pages.
- *2026-10-29 (after a machine restart):* a scan failed at the very end with "socket hang up". Root cause: the storage driver cached its first failure (storage container still starting) and every later save failed with it — screenshots also stopped loading. Fixed: failures are never cached, transient storage errors are retried, a missing object (null) is told apart from an outage (error), screenshot saves can no longer fail a scan (missing ones are listed in coverage), the error names the stage, `/api/health` reports storage, `pnpm dev` waits for storage. Tests added for each. The progress screen no longer redraws itself every 1.5 s (founder feedback): it updates in place, with steps, counters and a live feed of tested pages; a failed scan shows the stage and a **Run again** button. Same site afterwards: screenshots on 39 of 39 pages.
- *2026-10-29 (a Shopify store, 69toolz.com):* "No pages could be loaded" — our robots.txt matcher cut every rule at its `*`, so Shopify's `Disallow: /*/cart/` became `Disallow: /` and **every page of every Shopify store** looked forbidden. Rewritten to RFC 9309 (Allow, wildcards, `$`, longest match wins). Verifying the store's findings against the live site then removed false positives at the source: a field labelled only by its placeholder is a note, not "no label"; one-field search forms submit on Enter (no "missing submit button"); a tablet "overflow" the site clips with `overflow-x: hidden` (it blocked go-live) is not a scroll; a CSS file that failed once and worked on re-check is "intermittent" (needs review); a dead click on an unlabelled control is needs review. Also: the same problem on several elements is one finding listing the places; the page budget now covers every kind of page before a second of the same kind (cart, login, contact, policies, collections — not 26 products); non-page links (feeds, text files) are skipped; zero-page failures say why. Result on the store: 28 findings → 14, false "Not ready" → "Ready with risks", screenshots on 38 of 38 pages.
- *2026-10-29 (founder: "why one request at a time?", "responsive on all screens?"):* pages are now tested in parallel — several workers, each with its own browser (`SCAN_PAGE_CONCURRENCY`, default 3) — and a worker runs several scans at once (`WORKER_CONCURRENCY`, default 2). Responsive is measured on 11 screen sizes (320, 360, 375, 390, 430, phone landscape 844×390, 768, 1024, 1280, 1440, 1920) and stored per page; overflow becomes one finding per device group (phones / tablets / desktop) listing the exact sizes. Full pages also get a tablet screenshot. shophawk.ai: 361 s → 140 s while doing more.
- *2026-10-29 (founder: "the dashboard design is really bad — learn from qa.tech, but black"):* researched QA.tech's app in depth ([UX brief](research/competitors/qa-tech-ux.md), 38 screenshots) and rebuilt the dashboard as a React app (`apps/web`, served by the API). Built every P0 item from the brief, all deterministic: verdict-first scan report with a one-line headline and key-numbers strip (incl. last-5 history squares, browser engine, screens, languages), Summary tab (why this verdict, fix first, needs review, what we need from you with an action per gap, score by area, fixed, not covered), Findings as a list + detail split with a two-tone assessment card and the evidence dock (Network / Console per page, only errors, copy as cURL), a live run canvas (pages grouped by kind moving queued → testing → done, live screenshot), plus Ctrl/⌘+K, ideas for you, a cross-site Issues inbox and finding lifecycle (first seen, seen in N scans). New pipeline data: per-page network + console evidence, screenshots uploaded as pages finish, run context, site history.

- *2026-10-29 (founder: "how do you get login credentials? build it"):* built password logins with no AI key. The site owner saves a test account per role (Sites → Logins); the password is sealed with envelope encryption (AES-256-GCM data key per secret, wrapped by a master key derived from `VAULT_KEY`, bound to the project) and opened only inside the worker when the form is filled — it never comes back from the API and is checked absent from every scan row, result, finding, report and audit entry by the end-to-end test. A scan logs in, crawls the site **in a logged-in browser** (so script-built menus count), adds the pages a visitor cannot see, tests them with the saved session, and logs in again when the site ends the session (up to 3 times; parallel workers share one re-login). While logged in Proov never opens log-out links or plain links that cancel / delete / remove, never clicks "Log out", and the production write guard still blocks every change. Login failures are honest: the site's own error text, CAPTCHA and two-step codes are named, the scan still finishes, and a "fix the test login" to-do appears. Tested against a local shop whose sessions expire after 4 page loads and whose account page links to log-out and cancel-order traps. Running it on a local demo shop (customer + admin, 19 pages in 30 s) also exposed two older problems, both fixed with tests: a link that redirects to an already-counted page (e.g. `/account` → `/login`) made the crawler report a page cap that was never reached, with a false "Run a Deep scan" to-do (the cap now counts only pages left unopened); and the monitor test could time out on the first run of a day because the test database still held monitors from earlier runs (the test now isolates its own monitor).

- *2026-10-29 (founder: "any plan for email codes, authenticator apps, Google sign-in, CAPTCHA?" → yes, authenticator first):* two-step login with an authenticator app is built. The owner pastes the setup key (or the otpauth:// link) next to the password; it is sealed in the vault. Proov types the RFC 6238 code (verified against the RFC's own test vectors), handles one field or one box per digit, waits out a code that is about to expire and retries once with the next one. Without a key the result says exactly what to add. Building it found an old race in the login executor: it started listening for the page reload only after the click, so a fast server could finish first and the login took 15 s to report; it now listens before submitting (1.2 s, three runs). Editing a login no longer resets how long it is kept.

- *2026-10-29 (founder: "yes" to email codes):* sign-in by email is built. Every test login has its own Proov inbox address (`qa-<site>-<role>@inbox.proovqa.com`); with *email sign-in* on, Proov reads the code the site emails after the password, or opens the emailed sign-in link on sites with no password at all, then deletes the email. Proven with real email through Mailpit on the demo shop (code: 2.4 s, link: 1.4 s) and in the end-to-end test. Two bugs found and fixed on the way, with tests: the vault refused an empty sealed secret (an email-only login has no password), and a code at the end of a sentence ("…is 482913.") was not read. Waiting for a password field that never comes on a link-only site no longer costs 10 s. **Needs the founder:** mail for `inbox.proovqa.com` (an MX record + an inbound-mail service) before real customer sites can use it; until then it works locally and on staging sites that send to Mailpit.

- *2026-10-29 (founder: "build everything"):* the rest of the login and access plan is built. **Site access** (Sites → Access): a secret bypass header for the owner's firewall skip rule, with the exact Cloudflare expression to paste, and a staging password for sites behind a browser prompt; both sealed and sent only to the site's own host and subdomains — on every request of a scan, its logins and the plan preview. **Session import** for sites whose only sign-in is Google / Microsoft: the owner pastes a signed-in session; Proov keeps the site's cookies only, checks a page that only the account can open, and reports "paste a fresh session" when it ends. The end-to-end test puts a site behind a Cloudflare-style wall, a staging password and a Google-only dashboard, and checks that a third-party script server on its pages never receives either secret.

- *2026-10-29 ("build everything"):* Safari's engine (WebKit) and Firefox. After the Chromium pass, each key page is loaded again as an iPhone in WebKit and at desktop size in Firefox (light pass at that one size): a script error only that engine throws, a page it cannot load (retried once), overflow and failed requests become findings that say where they were seen, and the engine's screenshot is kept next to Chrome's. On in the Deep preset, a toggle in the scan box otherwise; CI installs all three engines with their system libraries and fails if one cannot start. On this WSL machine WebKit needs `libflite1` (`sudo npx playwright install-deps webkit`) — until then the scan lists Safari as not covered, never as passed.

- *2026-10-29 ("build everything"):* exports to where teams work. Sites → *Issues* connects GitHub Issues (fine-grained token, one repository), Jira Cloud (site, project key, email + API token) or Linear (team key + API key); Proov checks the token with the tracker before saving and seals it. A finding gets *Send to GitHub / Jira / Linear*, the scan's Export menu *Send open bugs*, and the issue link shows on the finding from then on — in every later scan of the same problem too, so nothing is opened twice. Bulk sending stops at the first refusal that would repeat (a dead token). *Findings (CSV)* joins the exports; every cell is quoted and a cell that could run as a formula (`=`, `+`, `-`, `@`) is defused, because titles and URLs come from the scanned site. The tracker clients are tested against each tracker's documented request format, and a wrong token was checked against the real GitHub API (clear refusal, nothing saved); the first real issue needs the founder's token. Also: CI now runs on Ubuntu 24.04 — the new `ubuntu-latest` image lacks the system packages Playwright 1.48's WebKit and Firefox need; with that, WebKit runs in CI.

- *2026-10-29 ("build everything"):* before / after. Every page's phone and desktop screenshots are compared with the same page in the site's previous scan (logged-in pages with the same account's); the change is stored per page with a picture that marks it in red. On the demo shop, after restyling one page, that page read 19.8% (desktop) / 33% (phone) changed and every other page 0%. It is shown, not reported as a bug: a person decides whether the change was meant.

- *2026-10-29 (test reliability):* with the new end-to-end files the full local gate started failing at random — a different quick database test timing out each run. Measured, not guessed: load 23 on 6 cores from the pipeline's own test files running side by side (each runs real scans with several browsers), then load 36–80 from other work on the same shared machine, with at most 22 database connections and zero lock waits throughout. Fixed at the cause: the pipeline's test files run one at a time, and its Postgres-backed tests get a 30 s limit (they take 0.2–1.2 s idle). End-to-end scans keep their own limits. CI (a dedicated runner) is the clean reference.

- *2026-10-29 (founder, on a CRM that needs a login: "why doesn't it ask me for login data?"):* logins could only be added in Sites, and a site only appears there after its first scan — so a login-only app got a report about its login page. Now the scan box checks the address as it is typed (the safety check's request plus one page load, read-only): when the site opens with a login page — a redirect to a sign-in address, or a password field on its first page — and no test login is saved, it says so and offers *Add a test login*, which creates the site and opens the Logins dialog with the detected login page filled in. Verified on the founder's site (redirect to `/login`, script-built form) and an open shop (no hint).

- *2026-10-29 (founder: "when I pick Staging, should it fill the forms and post? I don't see any form filled" → "add a checkbox … fill every case, required and optional, wrong data, everything"):* the scan did not test forms at all — the old form detector only read the HTML. Form testing is now a scan step of its own (see the table above), with one checkbox for sending. Found and fixed while building it, each with a test: a form posting to a form service on another host (Formspree, HubSpot) would have been **really submitted with sending off** — the stop covered only the site's own host; now every write from the page is stopped and analytics beacons never count as the form. Two more of the same kind: a newsletter that subscribes with a GET (the classic JSONP embed) and a page that saves a draft on every key would also have gone out — the stop now starts before the first key and also catches any request carrying what Proov typed. The saved session had expired by the time forms were tested on the demo shop, so the "Add address" dialog behind the login was never found — the form step now logs in again like the page tests. Proov's own stopped request showed up as the site's "Failed to fetch" script error. A fallback test phone (`0790000000`) could have been a real Jordanian number, and numbers were cut to fit short fields — only whole numbers reserved for fiction are used now. A change-password form was labelled a login form. A case that cannot pass because no safe value fits a required field is no longer run (only the empty form, with a note). Demo shop: contact form 9 cases, 1 bug (letters accepted in the phone number), 2 for review; "Add address" dialog behind the customer login 5 cases, all as expected, 3 test addresses saved.
- *2026-10-30 (overnight, founder: "build what you can without a key", "re-check the competitors", "many sessions and APIs at the same time"):* built the API inventory + passive API checks, many users at once, test-record cleanup and video + trace evidence, and re-checked the competitors ([re-check](research/competitors/recheck-2026-10-29.md)). Found and fixed while building, each with a test: (1) the full gate caught a form result read while the page was being replaced (a submit whose answer arrived before the next page took over) — the read now waits for the new document, also when a form posts to its own address; (2) a field gone from inside a list item was never reported as an API change (all list fields had been excluded to avoid false alarms on empty lists — now only an empty list is excused); (3) on a site that keeps one session per account, parallel logins knocked each other out and were reported as "logins fail together" — a login-after-login check now names the real cause; (4) cleanup kept a record whose read-back escaped the quotes Proov typed (`"Co"` → `\"Co\"` in JSON) — markers now match escaped text and the plain "Proov Test" token. (5) Uploads: a field that limits file types now gets a plain-text file (browsers do not enforce `accept` for a script-set file, so this tests the site's own check); and the probe re-send and the confirmation re-run had been run without the case's files — a form with a required upload was re-sent with it empty. (6) The live demo of *many users at once* reported "fails under parallel use" for an endpoint whose 401s were the demo shop ending sessions — and logged-in pages "worked" because the redirect to the login page was followed. Logged-in requests are no longer followed through redirects: a login redirect or a 401 / 403 counts as an ended session, reported once for review ("Sessions ended while several users were using the site"), never as a failure or a success. (7) 32 rules added in the last two days had only the generic "see the finding detail" fix hint — which also went into fix prompts and exports; each now has a specific hint in English and Arabic.
- *2026-10-30 (founder: "connect with GitHub and test it deeply in all cases"):* a live test on private test repositories (`laith-abinajem/proov-test-shop` and `-2`): connecting (bad repository name, short token, wrong token, missing repository, issues turned off — each a plain message; the token is stored only sealed, never in logs), sending (one bug, the same bug again, every open bug, a rescan, a 350-character title, from MCP, with no tracker connected), and a real pull request with the CI command (pass and fail, 1 new / 1 fixed) and the workflow's comment step. Eight problems found and fixed, each re-tested live: issue steps left out the visitor setting a bug needs (Saudi Arabic settings, dark mode, a 4G phone, a blocked third-party host, a first visit) — checks now give it as the first step, and the finding's language and time zone are recorded; text from the scanned site could @mention people, link other issues and show images in the customer's issue and pull-request comment — it is now inert (an invisible word joiner breaks mentions and references, since GitHub ignores a backslash before them); a closed issue whose problem was still found was silently linked — it is reopened with a comment (GitHub) or commented on (Jira, Linear); switching repository kept the old repository's issues — sent issues are now remembered per target; "needs review" findings were sent as proven — they now say so and carry a label; GitHub's rate limit read as a missing permission; the workflow's comment step failed the job when there was no pull request and edited whichever comment the bot wrote last (another tool's comment was overwritten in the test) — it now finds Proov's comment by a hidden mark; and a page whose script never ends held the forms step, and the whole scan, forever — the forms step now has a time limit per page and per case and says the page stopped responding. Still open: the workflow's `npx proov` needs the CLI published under a name we own on npm.
- *2026-10-31 (founder: "how is our connect with GitHub or GitLab? … yes please do it"):* GitLab Issues (gitlab.com or a self-managed GitLab: project path with subgroups, a project access token with the api scope): connect checks the project and says when its issues are off; send creates the issue; *Send again* reopens a closed one with a note. A GitLab CI job (Integrations → CI) tests each merge request's review app, puts the bugs in the merge request's test report (JUnit) and keeps one Proov note on it, found by the same hidden mark. Found while building it and fixed in the same change: a Jira site address (and now a GitLab one) was called as given — an address on, or leading to, a private network would have carried the token into Proov's own network; it is now looked up first and refused, and calls to a team's own address never follow a redirect. GitLab's own references (!12, $12, &12, ~label, %milestone) in site text are broken like @mentions. Tested against GitLab's documented API with recorded answers; a live test needs a GitLab test project and token.
- *2026-10-31 (founder: "we should be ready to connect with some other platform like Lovable or Replit"):* checked first what each offers: Lovable chat connectors accept custom MCP servers on all plans ([docs](https://docs.lovable.dev/integrations/chat-connectors)), Replit Agent adds custom MCP servers with headers such as an API key ([docs](https://docs.replit.com/replitai/integrations)), v0 takes custom MCP servers with custom headers or a bearer token ([docs](https://v0.app/docs/MCP)). So one remote MCP endpoint serves all three: `POST /api/mcp` on the API (Streamable HTTP), signed in with a Proov API key, each tool call run through the API's own routes in process with that key (same organization, row-level security and plan limits); Integrations shows the address and where to add it in each builder. It needs Proov at a public address to be reached; Bolt has no MCP of its own today (only the open-source bolt.diy) and reaches Proov through its GitHub sync and the CI job.
- *2026-10-31 (founder: "labels with filter for findings, e.g. performance"; "in forms … screenshots with the filled data in error cases"; "should be able to be sorted" on the API tab; "why things in Arabic and things in English?"):* each finding shows its area as a coloured label (Performance, Security, Accessibility …) on the scan's findings list and on Issues, and the scan's findings list filters by area (only the areas present, with counts) — the Issues page already had the area filter. A form case that ends as a bug or for review keeps the screen with the entry: the page after submit when the form still holds it (the entry and the site's answer together), else the form as filled in just before submit; it is the finding's screenshot and sits next to the case in the Forms tab. The API tab sorts by any column (slowest first, most calls, errors …) and filters to slow or failing endpoints. The Reports menu names every report in the screen's language; the grey line under each says which language the report is in.
- *2026-10-31 (founder: "can I test just 1 page from a big CRM?"):* a fourth scan size, **This page** — the address pasted and nothing else: one page as a visitor (what a visitor gets there, often the login page) and, with each saved test login, that same address — not the page the site opens after logging in, which is where a logged-in scan otherwise starts. Up to two full browser tests (visitor + account), forms and API included. Offered in the dashboard, the API (`onlyPage`), the CLI and MCP (`preset: page`); *Run again* keeps it.
- *2026-10-30 (founder: "test write on database from multi sessions at the same time + check if they have rate limit"):* two new opt-in tests in the forms step. **Several users saving at once** (checkbox; staging / test scans with "Submit forms with test data"): the correct entry again in a row, then a new entry from 5 sessions whose requests are held in the browser and released together (a second round confirms), then a double click — server errors only under parallel saves, duplicates of an entry the site refuses in a row, double clicks that save twice; every save goes into the cleanup ledger. **Rate limits** (checkbox, the owner's authorization): 15 wrong logins with a made-up account, 6 reset requests for Proov's test address, each from a fresh browser, stopping at the first 429, "too many attempts" message, CAPTCHA or slowdown. The end-to-end test plants each case on a local site (a members list that checks before it saves, orders that fail when saves overlap, a login without a limit and one with a 429 after five tries, a reset form without a limit). The form runner learned to hold a request until others are ready, to double-click, and to record every answer. Found on the way: every sent case used the same email, so a form that refuses a repeated email (members, sign-ups) refused every case after the first one it saved — and the correct entry was reported as "refused". Sent cases now each get an entry the site has not seen (a tag in the email and the test text), recorded for cleanup.

## Accounts — built locally before hosting (plan, 2026-10-30)

Founder: "build what you can without me." Everything here runs on one machine and is ready for hosting; only payment, real email and the public address wait. Each step is gated (typecheck, every test, boundaries) and lands on its own.

| Step | What | Done when |
|---|---|---|
| **A. Sign-in** — ✅ built 2026-10-30 | Accounts with a password (scrypt, Node's own, no new dependency), sessions in an HttpOnly, SameSite=Lax cookie (only its hash stored), sign-up, sign-in, sign-out, email verification (Mailpit locally, the real mailbox later), and a limit on wrong passwords for our own login — the rate-limit check Proov sells, applied to itself. Writes from the dashboard must come from its own origin. | A new user signs up, verifies the email, signs in; 5 wrong passwords lock the account for a few minutes; tests prove all of it |
| **B. Each customer sees only their own** — ✅ built 2026-10-30 | Every route resolves the organization from the session; sites, scans, findings, monitors, flows, logins, trackers and exports are read and written only inside it. A site's address is unique per organization (two customers can test the same site). The local workspace keeps working as one organization for development | Tests prove one organization can neither read nor change another's site, scan, finding or setting (a 404, never a 403 that confirms it exists) |
| **C. API keys** — ✅ built 2026-10-30 | Keys per organization for the CLI, CI and MCP: shown once, stored as a hash, named, last use shown, revocable; `PROOV_API_KEY` in the CLI and MCP | The CLI and MCP work with a key and stop the moment it is revoked |
| **D. Plans and limits** — ✅ built 2026-10-30 (the numbers are pilot hypotheses) | Plans with scans per month, pages per scan and monitors, enforced before a scan starts; usage shown; the monthly AI allowance ledger (01 § Pricing rules) ready for the first model calls | A scan over the plan is refused in plain words; usage matches what ran |
| **E. Team** — ✅ built 2026-10-30 | Invite by email, roles (owner, admin, member, viewer), leave and remove | A viewer cannot change anything; an owner cannot be removed by an admin |

**A–C as built** (`apps/api/src/auth.ts`, `routes/auth.ts`, `routes/keys.ts`, `context.ts`; tests in `apps/api/src/app.test.ts` on their own `proov_api_test` database):

- Sign-up asks only for the email; the emailed link (24 hours) opens a page where the person chooses the password and is signed in — so whoever reads the inbox sets it, and signing up first with someone else's address gains nothing (review 2026-10-30). Other confirmation links for that address stop working once one is used. An unconfirmed account has no password, so it cannot sign in or scan. Sign-up and *forgot password* answer the same whether or not an address has an account; a sign-up with a taken address emails its owner instead. A reset link works once for an hour, ends every other session and lifts the lock. At most three reset emails an hour per account.
- Wrong passwords: 5 lock the address for 15 minutes — each attempt is counted before its password is checked, in one statement, so guesses sent at once share the same five; 30 attempts per requester address in 10 minutes, whatever the email (`TRUST_PROXY` takes the address from the load balancer once hosted). Account emails are sent without making the request wait, so an address with an account answers as fast as one without.
- Every `/api` and `/artifacts` route needs a session or a key, except health, the sign-in routes and the README badge; the check is made on the route the router matched (an encoded `/%61pi/…` is the same route), and the test sends every registered route — and encoded paths — a request with no sign-in and expects 401. Another organization's site, scan, finding, monitor, flow, login, tracker, share or file answers 404. A session's writes must carry the dashboard's own `Origin`; a viewer only reads.
- The first account on an installation owns the existing *Local workspace* (its sites and scans); each later account gets its own organization. A monitor's scans stay in the monitor's organization; the one-off `pnpm scan` command writes into Local workspace.
- Keys: `proov_` + 32 random bytes, only the SHA-256 stored, the first 12 characters shown to tell keys apart, last use kept to the minute; a key acts as a member (scans and reads) and cannot make or revoke keys; only an owner or admin, signed in, manages them. The CLI and MCP send `PROOV_API_KEY`; a refused key says to make a new one.

**D as built** (`packages/core/src/plans.ts`, `packages/pipeline/src/plan-limits.ts`, ledger table `org_usage`; tests in `apps/api/src/app.test.ts` § plans):

- One table of plans — Free, Monitor, Pro, Team, and Internal for Proov's own workspace (no limits, set only by an operator; the local tools' *Local workspace* is on it). Each plan sets scans a month, pages per scan, monitors and the monthly AI allowance; the numbers are hypotheses (01 § Pricing hypotheses) and live only in that file.
- Every scan start takes one of the month's scans with one conditional update, so five scans started together with three left start exactly three. A scan or monitor asking for more pages than the plan is brought down to it and told so (the dashboard's Standard preset asks 40; Free tests 25). Monitors are counted and added under a lock on the organization, so parallel requests cannot pass the limit. A failed scan is never charged: it gives its scan back to its month, once, however often it is retried. A scan asking for more pages than the plan, a scan with none left, a monitor over the number and *Run now* with none left are refused in plain words (HTTP 402); a monitor's scheduled run with none left is skipped and logged. The runner also caps the pages it tests to the plan, whatever the scan asked. The month is the UTC calendar month until billing sets each subscriber's own period.
- The AI allowance (01 § Pricing rules) is a required part of the AI gateway: every model call reserves its estimated cost against the month first (one conditional update, so two calls cannot both take the last of it), settles the real cost after, and gives the reservation back when the call fails; the owners get one email at 80%; at 100% the call is refused with `AllowanceExceededError`. Free has no AI (it earns nothing). It is ready for the first model calls; none exist yet.
- The dashboard shows the plan and the month's scans (and AI, on plans that have it) under the signed-in email; `GET /api/usage` returns the same.
- A site's address is unique within an organization in the database now (unique index), and the first two scans of a new site at once share one site record.

**E as built** (`apps/api/src/routes/team.ts`, the invitation and organization routes in `routes/auth.ts`, the Team page; tests in `apps/api/src/app.test.ts` § team):

- Owners and admins invite by email with a role; the link works once, for 7 days, for the address it was sent to (a signed-in person with another address is refused); a new invitation for the same address replaces the open one; at most 20 a day per organization. A new address chooses a password on the link and is in (the link confirmed the email); an address with an account signs in and accepts.
- Owners manage everyone; admins manage admins, members and viewers but never an owner and never make one; members and viewers manage no one; an API key never manages the team. The team always keeps an owner: the last one can neither step down nor leave (changes are made under a lock on the organization, so two owners cannot remove each other at once). Someone removed, leaving, or moved below admin loses the API keys they made and the invitations they sent.
- Removing someone ends their sessions in that organization at once. Accepting, switching organization and leaving are the person's own, so a viewer may do them; everything else a viewer sends is refused. Someone in several organizations switches under their email; someone who left every team gets a new organization of their own at the next sign-in.

Not yet, and why: per-project key scopes (keys are per organization until teams use several sites with different owners); CAPTCHA on sign-up and reset (needs a Turnstile key on the hosted domain); *Built 2026-10-31:* a password known from data breaches is refused wherever one is chosen (the confirmation link, a reset, joining a team) — Have I Been Pwned's range API, only the first five characters of the password's SHA-1 leave the server, and an unreachable list never blocks anyone (NIST SP 800-63B § 5.1.1.2). Your account (the email in the sidebar) lists where the account is signed in — browser, address, last active — with Sign out for one and Sign out everywhere else; a sign-in from a browser the account has not signed in from before emails its owner, with a link to set a new password. **Two-step sign-in** (Your account → Set up): an authenticator app's code after the password, each code accepted once, ten single-use recovery codes, wrong codes locked like wrong passwords; optional for now — making it required for owners and admins, passkeys and step-up are the founder's call (06 § C10).

**F. Plan & usage page** — founder, 2026-10-30: "we need to add a section to upgrade the plan and make it easy to follow the plan and upgrade". Built (the page, `apps/web/src/pages/Plan.tsx`, and `GET /api/plans`): this month's scans, monitors and AI against the plan, amber at 80% and red when used up, the date the month starts again; the plans side by side with the current one marked; *Upgrade* (owners and admins) shows every limit before and after and the price, then *Continue to payment*. The sidebar's plan line opens the page, and a line above the scan box says when the month is nearly or fully used, with *See plans*. **Waiting on billing:** *Continue to payment* stays off until the payment provider is chosen and connected (01 § Open decisions — company country decides it); then it opens checkout, the provider's confirmation sets the plan, and downgrades and cancelling follow the same page. Until then Proov changes a plan by hand (RUNNING.md).

Later, with hosting: payments (Stripe or a Gulf provider) feeding the plan, two-step sign-in for owners (01 / 06 § Phase plan), and the hosted mailbox.

### G. Row-level security — ✅ built 2026-10-31 (founder approved the design)

Why it waited for review: it touches every query the API makes, and the obvious way to do it — one database connection held for each request, with the organization set on it — is the hold-and-wait pattern that froze ShopHawk's event bus in production.

As built (migration 0024, `packages/db` `orgScoped`, `apps/api/src/app.ts` preHandler; tests in `apps/api/src/rls.test.ts`) — the design below, with one simplification: there is one login, and each scoped transaction switches to the role `proov_api` (`set_config('role', …, true)`), so no second password exists to keep.

1. **Two database roles.** Migrations and the worker connect as the owner (`proov`), which row-level security does not apply to — scans, monitors and the queue work across organizations by design. The API connects as `proov_api`, a login role that owns nothing, so every policy applies to it.
2. **Policies on every table that holds a customer's data**, keyed on `current_setting('app.org_id', true)::uuid`: direct (`organizations.id`, `memberships`, `projects`, `api_keys`, `invites`, `org_usage`, `sessions`) and through the site (`scans`, `findings`, `pages`, `page_results`, `evidence`, `monitors`, `site_logins`, `site_access`, `issue_trackers`, `sent_issues`, `flows`, `share_links`, `domain_verifications`, `environments`) — each with an index on the joining column. When the setting is missing, nothing matches: forgetting it fails closed.
3. **The organization set per query, not held per request.** Every API query runs as `select set_config('app.org_id', $org, true); <the query>` in one short transaction on whatever pooled connection is free, through a Drizzle wrapper that `ctx.db` becomes for signed-in requests. No connection is held while a request waits on anything else, so the pool cannot deadlock.
4. **The few cross-organization paths say so in code**: sign-up, sign-in, the public share page, the badge and the invitation link use the owner connection, through a separately named handle (`ctx.systemDb`), so a review sees each one.
5. **Proof:** `apps/api/src/app.test.ts` runs as `proov_api`; a new test turns the application checks off for one route at a time and expects the database itself to answer "not found" for another organization's rows.

Cost: about a day, plus a load test of the pool before hosting.

## Phase 1 — Quick Scan (weeks 3–6)

- Profiler (P1–P4 signals, platform fingerprint, locales).
- Page inventory (sitemap, crawl, SPA routes, templates, sibling locale hosts) + page pass: **light** checks on every page, **full** checks on representatives; report as a page tree (collapsed by cluster on big sites).
- L0 detectors: axe, console/network, links (external via Gatekeeper HEAD), Lighthouse, passive headers, SEO, responsive, content, per-instance data checks, **RTL v1 (deterministic checks)**, design consistency, go-live hygiene, UGC-region exclusion.
- **English/US pack v1** (formats, privacy links, accessibility priority, English copy suggestions) alongside RTL v1; reports in Arabic or English per organisation.
- **Prompt-injection detector + stripping** before any judge prompt (site brief v0 and summaries already use a model in this phase).
- Unverified requesters see a count of security issues, never the details.
- Passive API checks on observed traffic (errors, speed, contract snapshot). **Built 2026-10-30** — see Build progress.
- Site brief v0 from public pages (unconfirmed — ordering only).
- Passive-only mode for unverified domains.
- Report v1 as **two files**: owner PDF (Arabic first, business language) + developer report (HTML + PDF); scores per dimension, coverage map, not-covered list, generic fix hint per finding, **go-live checklist preview** (passive items only).
- Compromise indicators + target reputation check; sandboxed browsers.
- **Gatekeeper service** (first contact with every new site); email verification + CAPTCHA on signup and Quick Scan.
- Consent records, report disclaimer, outreach notice + opt-out, status page, security.txt.
- Report design first, on tokens; marketing site (Framer or code).
- Minimal web app: enter URL → see report. Email capture.
- Outreach: founder runs 30 scans on Gulf/Jordan sites, sends reports, and interviews ~10 site owners/agencies about their pain (customer discovery).

## Phase 2 — Audit

Too much for one block of weeks, so it is split. Durations are estimates for one founder + Claude.

### Phase 2a — Audit core (weeks 7–14)

- **Salla checks before starting** (see [Platform direction](#platform-direction-salla-first)): can our browser test a Salla store despite its bot protection; does checkout need shopper phone OTP; do app install permissions prove store ownership; app store rules and revenue share. Answers change 2b scope.
- Auth kit: ~~password, **multiple roles**, session reuse, TOTP, email inbox with generated test-user addresses, basic auth, per-project bot-protection bypass header~~ — all built early (see Build progress); the hosted inbox needs mail on proovqa.com.
- Pre-flight with per-area blockers, page checkpoints, partial reports, fair-billing rules, AI-outage handling.
- Page pass deep: element inventory + element-by-element on full pages; per-role inventory; modal/tab/wizard states; inventory confirmation (by cluster on big sites).
- Input engine (equivalence, boundaries, decision tables, state transitions, error-guessing list) — production: client-side only.
- Flow charter planner + flow pass with pre/post conditions.
- Triage → reproduction → independent verifier (deterministic-oracle rejects → Needs review) → unconfirmed bucket.
- Severity / priority / confidence / oracle / owner on every finding; evidence pack; downloads parsed in the isolated parser.
- Production permissions (per action and per form), submission caps, environment attestation, created-records ledger + cleanup checkbox.
- **Review console** (`apps/admin`) with tier rules; customer dispute / accepted-risk / won't-fix statuses.
- Experience library **collection**: every approved/rejected/missed finding saved as a candidate pattern (founder approves with one click) — start collecting from the first pilot.
- **Playwright WebKit** at phone width for L0 + critical flows.
- UI-state rules; responsive critical flows at phone width.
- **Verdict** (computed by code) with "not testable" states; health verdict wording for live sites.
- Profile packs P1, P2 and the P4 basics (auth, CRUD round trips, validation).
- Security items for Phase 2 in [06 Security § Phase plan](06-security.md#phase-plan).
- **Before the first paid audit:** terms, privacy policy, **DPA** reviewed by a lawyer; insurance quotes; credential auto-delete at end of re-test window; restore test; runbooks.
- Paid pilots (P1/P2 sites first); founder reviews every finding.

### Phase 2b — Audit complete (weeks 15–20)

- Site brief with customer confirmation; business rules → Claims checks; re-confirmation when rules' source pages change.
- Active API checks on test environments (server-side validation, bad input → 5xx, double submit), API vs UI consistency, excess data exposure.
- One Gulf payment aggregator profile (founder picks) + **Stripe test-mode profile**; payment expectations per egress country + browser; US sales-tax checks; P3 pack (Money tour) + platform packs.
- **US region** stood up when the first US customer signs up (code is already region-ready).
- **Re-test**: replay open findings, change detection (skeleton fingerprint), restructured areas from scratch, new-form permission prompts, flow re-recording, allowance + credits, fix report.
- **Platform verification apps** (whichever the checks above allow) + "send to my web person" flow.
- Agency basics: client sub-projects, per-client consent, per-account concurrency limits, **white-label owner PDF** (logo/colour from tokens; disclaimer fixed).
- Phone OTP numbers here **if** the Salla-style check says shoppers need them.
- Bug zoo v1: all four profiles, incl. API, design, UI-state and RTL seeded bugs.
- Mutation runner (nightly) + first mutators per rulebook category; "known bugs" question in the audit intake.
- **Experience round** (step 7b): pattern matching, ranking, run within budget; stats per pattern.
- **Feature test mode**: feature/acceptance-criteria intake (text + Jira/Linear/GitHub), scope-to-change, pass/fail-per-criterion result, re-run on demand/schedule/webhook. The recurring product — pilot it with a design-partner team that has 0–1 QA.

### Platform direction: Salla first

Decided 2026-10-28 (founder delegated the choice). Facts as of that date:

| | Salla | Zid |
|---|---|---|
| Size | ~44% of Saudi stores, ~19.6k stores (AfterShip third-party estimate); Salla itself claims 60,000+ active retailers | ~12.5%, ~5.6k stores (AfterShip estimate); Zid claims 13,500+ active stores |
| Developer access | Self-serve Partners Portal: create apps, **demo stores**, publish to the Salla App Store, OAuth 2.0, webhooks ([docs.salla.dev](https://docs.salla.dev/421410m0)) | Partner account, then a **signed partnership agreement**, then Zid's review before listing; private apps need the merchant on Pro/Enterprise ([docs.zid.sa](https://docs.zid.sa/zid-apps-overview)) |
| Risk found | A third-party tool reports Salla sites use **bot protection** that blocks its crawler ([wmtips](https://www.wmtips.com/technologies/compare/salla-vs-zid/)) — must test first | Slower start (agreement + review) |

**Why Salla first:** the biggest share of Saudi stores, a self-serve developer portal, demo stores (perfect for the P3 bug zoo), and its app store is a **sales channel** to tens of thousands of merchants — the right fit for a solo founder.

**Order:** Salla → Zid → Shopify / WooCommerce / WordPress (global platforms, more competition, later).

**Checks before building the Salla app** (1–2 days, Phase 2a start):
1. Open a Salla Partners account and a demo store.
2. Load the demo store and 3–5 public Salla stores with our Playwright setup — does bot protection block us? If yes: is there a way through for app-installed stores? If no way: Salla stores get light checks only, and we rethink.
3. Walk the demo store's checkout — is shopper phone OTP required? (decides whether Gulf numbers move into 2b).
4. Read app permissions — does an install prove store ownership, and what store data can we read (products, prices for per-instance checks)?
5. Read app store rules: review process, pricing options, revenue share.

The Salla app is built only if checks 2 and 4 pass.

## Phase 3 — Monitor (months 4–6)

- Compile explored paths into Playwright flow files (intent + locator chain + assertions).
- Replayer with reviewable locator heals; money/auth steps and assertions never heal.
- History oracle: new / existing / fixed / regressed; API contract drift.
- Deploy webhook triggers Re-test automatically.
- Experience library **promote/retire** automation; promoted patterns become rulebook items/detectors with mutators.
- Schedules; Slack/email alerts on new/regressed only. **(built early 2026-10-29)**
- Jira / Linear / GitHub issue export; JSON/CSV export; Playwright project download (**built 2026-10-30**). **(Markdown issue, JSON, JUnit, fix prompts, evidence zip, CSV and direct GitHub / Jira / Linear push built early 2026-10-29; Playwright download built 2026-10-30)**
- Billing + plans with hard budgets: the per-scan cap (built in `packages/ai-gateway`) plus a **per-subscriber monthly AI allowance** tied to the plan price, with a ledger per account and period, a warning at 80% and AI steps stopped at 100% ([01 § Pricing rules](01-product.md)). Wired with the first real model calls (the Claude key), before any paid plan opens.

## Phase 4 — CI gate and depth (months 6–9)

- GitHub/GitLab PR checks on preview URLs; one consolidated PR comment; silence on green.
- Gulf SMS numbers (unless pulled into 2b); 3DS handling; KSA egress; more payment profiles (Tamara, Tabby, HyperPay, Moyasar — whichever not yet done).
- Firefox; RTL visual baselines.
- SSO test logins via customer-issued tokens.
- Multi-role checks (authorized, customer-supplied accounts), incl. API object-level authorization.
- Customer API specs: OpenAPI / Postman / GraphQL schema.
- Design vs Figma comparison.
- Pairwise generator; full agency plan (white-label dashboard, bulk scans).
- **Fix guides add-on** (platform-specific).
- MCP server so coding agents can request a scan. **(built early 2026-10-29: `apps/mcp`; `proov ci` CLI too)**
- Publish our precision number (from the real set) and how it is measured.

## Phase 5 — Scale and regulated buyers (later)

- Managed tier (human verifier with SLA — first hire when revenue allows).
- SOC 2 Type II, audit-log export (the DPA already exists from Phase 2).
- Multi-region with per-project region pin; self-hosted runner; in-region / self-hosted inference.
- Native mobile (iOS/Android).
- Government readiness: local entity, Arabic proposals, partners.

## Quality measurement

We do not claim quality — we measure it.

### Three test sets + random planted bugs

Bugs we plant by hand are biased: we know where they are and tend to make them the kind our checks catch. So quality is measured on three sets, plus automatic random bugs.

| Set | What it is | Measures | Used for |
|---|---|---|---|
| **1. Bug zoo** | Small sites **we build** (one per profile P1–P4), with hand-planted bugs across every category + clean "tricky" pages (legit 2029 dates, A/B variants, slow loads, unusual valid inputs) | Precision + recall on known bugs | Regression gate: a change to prompts/rules/models must not lower the score |
| **2. Real set** | Every finding approved or rejected in the [review console](02-architecture.md#review-console-internal) on real sites | **Precision** on bugs nobody planted | The number we trust and publish |
| **3. Missed set** | Before each pilot/audit, the customer lists bugs they already know about; after the scan we check which ones we found | **Recall** on real bugs | Shows what we miss → new rules and detectors |
| **+ Random mutations** | A script injects random bugs into clean copies of bug-zoo sites (and of sites we're allowed to copy): remove `dir="rtl"`, break a link, change a price in an API response, drop a form's server-side validation, hide a button at 375px, inject a spam link, add an unknown script on checkout… Location and type chosen randomly, logged, unknown to whoever tunes the rules | Recall without our bias | Run nightly; recall per category tracked over time |

Mutation catalogue lives in `bugzoo/mutations/` — one mutator per bug type, each tied to the rulebook item it should trigger. Every new rule must come with at least one mutator that proves it fires.

### Metrics

| Metric | Definition | Target (hypothesis) |
|---|---|---|
| Precision (real set) | approved ÷ (approved + rejected) in the review console | ≥ 90% before paid launch; ≥ 95% target |
| Precision (bug zoo) | real ÷ reported on the bug zoo | No drop allowed between releases |
| Recall (missed set) | customer-known bugs we found ÷ customer-known bugs | Tracked per pilot; target ≥ 80% (hypothesis) |
| Recall (mutations) | random planted bugs found ÷ planted | Per category, nightly; no drop allowed between releases |
| Raw FP rate | candidates rejected by verification ÷ candidates | Tracked — shows how much the gate saves |
| Dispute rate | findings customers dispute and we then reject ÷ findings sent | Tracked; feeds the real set |
| AI cost per scan | ledger total per profile | P1 ≈ cents; P4 audit ≪ audit price |
| Time to report | scan start → report | P1 minutes; P4 under a few hours |
| Coverage | pages/states/forms tested ÷ discovered | Reported, never hidden |

### Gate

Any change to prompts, rulebook, detectors or models runs the bug zoo and mutations in CI **several times** (AI is not deterministic). A drop beyond a tolerance band blocks the merge; a fallback or new model must pass the same gate before it is enabled.

**The published number** is real-set precision only. After pilots, S1/S2 are reviewed when possible and a random weekly sample of S3/S4 is reviewed, so every severity stays measured.

## Who does what

| Area | Founder | Claude |
|---|---|---|
| Product calls (scope, pricing, what to cut) | ✅ decides | proposes options with evidence |
| Architecture and code | reviews, approves | designs, writes, tests |
| Rulebook and prompts | reviews | writes, measures on bug zoo |
| Bug zoo | reviews | builds |
| Sales, pilots, customer calls | ✅ owns | prepares reports, emails (AR/EN), demos |
| Human verification in pilots | ✅ owns | prepares evidence packs |
| Infra accounts, billing, legal | ✅ owns | documents setup |
| Continuity between sessions | — | keeps docs and memory current |

## Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Customers don't pay the prices we hope | Unknown — no regional data | High | Paid pilots in Phase 2 before building Phase 3+; agencies as channel |
| False positives destroy trust | High without the gate | High | Verification gate, three test sets, founder review in pilots |
| Founder becomes the review bottleneck | High once volume grows | Medium | Review only in pilots; afterwards sampling; deterministic findings never wait; Managed tier funds a reviewer |
| Our agent damages a customer's live site | Low with controls | Very high | Default-deny writes on production, permissions + caps, environment attestation, ledger and request log as proof |
| Most small businesses can't verify ownership | High | High | Platform apps + "send to my web person"; verify platform programmes early in Phase 2a |
| Phase 2 takes longer than planned | High | Medium | Split into 2a/2b; sell P1/P2 audits after 2a |
| AI cost per scan too high | Medium | High | AI ladder, hard budgets, ledger per stage, replay without AI |
| Legal issues scanning sites without consent | Medium | High | Unverified = passive public pages only; clear user agent; opt-out |
| Bot protection blocks scans | High on big sites | Medium | "Unverifiable" status; customer allowlists our IPs |
| Solo bandwidth | High | High | Strict phases; sell before building ahead; Claude builds, founder sells |
| A funded competitor adds Arabic/RTL | Medium (e.g. Thunders, Tunisia/Paris) | Medium | Move fast in the Gulf; depth in RTL + payments + local relationships |
| Data residency rules tighten (draft Saudi amendment, unconfirmed) | Unknown | Medium–High | Single Gulf region from MVP; AI-off mode; in-region inference in Phase 5 |
| Model behaviour changes on upgrades | Medium | Medium | Prompt versions + bug zoo gate before switching models |

## Decision log

| Date | Decision | Status |
|---|---|---|
| 2026-10-27 | Sell verified findings, not generated tests | **Approved** 2026-10-28 |
| 2026-10-27 | Deterministic first, AI last (L0–L3 ladder) | **Approved** 2026-10-28 |
| 2026-10-27 | TypeScript + Playwright + Postgres (incl. queue) | **Approved** 2026-10-28 |
| 2026-10-27 | Unverified domains are passive-only | **Approved** 2026-10-28 |
| 2026-10-27 | Arabic/RTL, MENA payments, Gulf region are MVP scope | **Approved** 2026-10-28 |
| 2026-10-28 | Site brief step; business rules become tests after customer confirmation | **Approved** 2026-10-28 |
| 2026-10-28 | APIs tested: passive on every scan, active on verified test envs, specs in Phase 4 | **Approved** 2026-10-28 |
| 2026-10-28 | Go-live verdict against a published checklist — a readiness review, never a guarantee | **Approved** 2026-10-28 |
| 2026-10-28 | Re-test: replay open findings; restructured areas retested from scratch; full rescan on redesign | **Approved** 2026-10-28 |
| 2026-10-28 | Design direction: Linear (app, report), Framer (marketing); one token source; RTL-first | **Approved** 2026-10-28 |
| 2026-10-28 | pnpm monorepo with CI-enforced package boundaries | **Approved** 2026-10-28 |
| 2026-10-28 | Page-by-page backbone: full inventory first, every page a status, element coverage; flow pass after pages | **Approved** 2026-10-28 |
| 2026-10-28 | Production permission checkboxes (off by default; real payments never) + cleanup checkbox with created-records ledger | **Approved** 2026-10-28 |
| 2026-10-28 | Security doc: secrets never reach the model or artifacts; prompt-injection, SSRF and tenant-isolation controls from Phase 0 | **Approved** 2026-10-28 |
| 2026-10-28 | Two report files: owner PDF + developer report | **Approved** |
| 2026-10-28 | One-line generic fix hint in core; detailed fix guides are a paid add-on | **Approved** |
| 2026-10-28 | Review console for the founder before release | **Approved** |
| 2026-10-28 | Failed scans: pre-flight, checkpoints, partial report, fair billing; hacked/malicious site protection + compromise indicators | **Approved** |
| 2026-10-28 | Quality: three sets — bug zoo (regressions), real set from review console (published precision), missed set from customers (recall) — plus nightly random mutations; every new rule ships with a mutator | **Approved** |
| 2026-10-28 | Manual paid audits before building ("sell before build") | **Declined for now** — revisit later |
| 2026-10-28 | Email verification + invisible CAPTCHA + 2FA (passkeys/authenticator, required for owners/admins, step-up for sensitive actions; no SMS) | **Approved** |
| 2026-10-28 | Gatekeeper: isolated first-contact service; nothing else touches a new site before its verdict | **Approved** |
| 2026-10-28 | Legal and resilience: terms/privacy/DPA via lawyer, consent records, insurance, founder hardware keys, separate scanner domain/IPs, spending limits + kill switch, tested backups, status page, responsible disclosure, data minimisation | **Approved** |
| 2026-10-28 | Global core + regional packs: English/US and Arabic/RTL + MENA at launch; multi-region-ready code from Phase 0, US region when first US customers arrive; reports in the customer's language. Recommended market order: MENA first, US self-serve open | **Approved** (market order: founder to confirm) |
| 2026-10-28 | Review-agent round 2 (~12 new checks): build/commit pinning, cross-user CDN cache leak (S1), stale assets after deploy, privacy actions (deletion/export work, consent respected), exposed files, domain expiry, mobile keyboard type, EXIF rotation, price/stock mid-session, confirmation-refresh dedup, filter-state-in-URL, Gmail/Outlook render limitation | **Approved** |
| 2026-10-28 | Review-agent additions adopted (~10 new checks): Samsung Internet, OS dark mode, reduced motion, connection-loss recovery, third-party failure resilience, analytics-firing, structured data, Arabic-Indic digits in inputs, back-after-logout, stacked coupons, gateway cancel-return | **Approved** |
| 2026-10-28 | Feature test mode (test one feature/change vs acceptance criteria, every release) as a first-class recurring product alongside full audit; honest positioning "3 QA → 1, not 0"; built in Phase 2b, wired to CI in Phase 4 | **Approved** |
| 2026-10-31 | Learn from public bug trackers before customer issues arrive: ~2,000 public reports (webcompat, WooCommerce, Shopify Dawn, open-source CRMs, restaurant, clinic and dashboard apps) sorted by symptom and catchability ([public issues](research/public-issues/README.md)); the three largest AI-free gaps built — errors after a click, list search, saved entries read back | **Approved** (founder: "search and try find some issues to learn from them", then "yes" to building the top three) |
| 2026-10-28 | Experience library: approved/missed/rejected findings → anonymous patterns → extra experience round on new sites → proven patterns promoted to permanent checks, weak ones retired | **Approved** |
| 2026-10-28 | Platform direction: Salla first, Zid second, global platforms later; Salla app only after the 5 checks pass | **Approved** (founder delegated) |
| 2026-10-28 | Deep security testing (real attacks) documented but **parked** — not built, sold or shown; gated behind signed authorization + verified owner + staging only + licensed partner + insurance if ever enabled | **Parked** (founder: not selling it) |
| 2026-10-28 | Full review (own pass + independent scenario walkthrough, ~60 issues): default-deny writes on prod, submission caps, environment attestation, verification rework (platform apps, re-check, scope, HTTPS), no security details to unverified requesters, verdict in code with "not testable" states, injection stripping before judges, light/full check depths, WebKit in Phase 2, Phase 2 split into 2a/2b, review tiers, finding owner + customer statuses, locale config per site, AI-off mode, phase numbers as the only timeline | **Approved** 2026-10-28 |
| 2026-10-29 | Adopt every competitor feature that needs no AI key: fix prompts (per bug + bundle), "why this might not be a bug", exports (JSON, JUnit, Markdown issue, SHA-256 evidence zip), `proov ci`, MCP server, change-only monitoring, share links, plan preview + estimate, effort presets, bot page, customer to-dos ([synthesis](research/competitors/README.md)) | **Approved** (founder: "take any great feature") |
| 2026-10-29 | Fix AI (YC F24) is not a competitor — pivoted to travel (Vaya) | Recorded |
| 2026-10-29 | robots.txt: `User-agent: ProovBot` group wins over `*`; every `Disallow` path obeyed; `ProovBot` + `Disallow: /` = we refuse the scan; a blanket `*` `Disallow: /` is reported (staging leftover), not obeyed | **Decided under founder delegation — founder to confirm** |
| 2026-10-29 | `noindex` is a go-live blocker only on the home page; sign-in / sign-up / checkout / account / thank-you / search pages are expected to be `noindex`; other pages → non-blocking "confirm intended" | **Decided** (false blocker found on a real site) |
| 2026-10-29 | Share links: expire (max 90 days), revocable, token hash only, **never include security details** | **Decided** |
| 2026-10-29 | Light pass loads every page in a real browser (screenshots, console/network errors, overflow); Quick preset keeps HTML-only light checks for speed | **Decided** (founder asked for screenshots of every page) |
| 2026-10-29 | A check that could not run is reported as **untested**, never as passed; pages get a hard deadline and one retry on load failure | **Decided** |
| 2026-10-29 | Findings group by rule + problem statement (one finding lists every place it occurs); measured numbers live in the detail, not the title | **Decided** (a 5× repeated contrast finding looked unprofessional) |
| 2026-10-29 | robots.txt read per RFC 9309 (Allow, `*`, `$`, longest match wins) | **Decided** (the old prefix match blocked every Shopify store) |
| 2026-10-29 | A first-party file that fails once is fetched again before reporting; working on retry = "intermittent", needs review | **Decided** |
| 2026-10-29 | Dashboard rebuilt as a React app (`apps/web`) on the design tokens, black theme, structure from the QA.tech UX brief; the old one-file dashboard is retired | **Decided** (founder: design was bad) |
| 2026-10-29 | Requests blocked by Proov's own safe mode are shown as "blocked by Proov", never as the site's failures | **Decided** |
| 2026-10-29 | Test logins: only on owner-verified sites; login page must be on the site or a subdomain and use HTTPS (plain HTTP only for local addresses in dev); one login per role; kept 30 days by default (1 / 7 / 30 / 90 days or until deleted), then deleted with its screenshot | **Decided** (founder: "build it") |
| 2026-10-29 | While logged in: never open log-out links or plain links that cancel / delete / remove / unsubscribe, never click a "Log out" control; such links are listed as not opened | **Decided** |
| 2026-10-29 | Logged-in pages = pages the account reaches that a visitor did not get (by final address); they get the same page budget as the public site; failed logins never become findings — they are a coverage gap with a to-do | **Decided** |
| 2026-10-29 | `pipeline` may import `auth-kit`: the worker is where credentials are opened ([02 § dependency rules](02-architecture.md)) | **Decided** |
| 2026-10-29 | Visual change between scans is information on the page, not a finding (changes are often intended); pictures of the change are kept from 0.5% changed | **Decided** |
| 2026-10-29 | Issue trackers: one tracker per site; one issue per problem (fingerprint) per tracker; tokens sealed and checked before saving; security details hidden from the requester are never sent | **Decided** |
| 2026-10-29 | Other engines re-check the key pages only (Chromium does every check on every page): WebKit as an iPhone, Firefox at desktop; Deep turns both on | **Decided** |
| 2026-10-29 | Site access secrets (bypass header, staging password, pasted sessions) go only to the site's own host and its subdomains — never to third-party hosts a page loads; the bypass value is shown to the owner (it must be pasted into the firewall), the staging password never | **Decided** |
| 2026-10-29 | Two-step login order: authenticator apps (TOTP) now; email codes / magic links next (own inbox on proovqa.com — needs the domain's mail set up); Google / Microsoft sign-in never automated (non-SSO test login or a pasted session instead); SMS only if Salla requires it; CAPTCHA never solved (staging test keys, WAF bypass header) | **Approved** (founder: "yes") |
| 2026-10-29 | Form sending is one checkbox, *Submit forms with test data*, allowed in **any** environment for a verified owner (a site may have a test account on its live version); with it the correct entries and at most two wrong entries per form are sent; without it nothing a form sends leaves the browser. Supersedes, for forms, "one valid submission per form, invalid input client-side only on production" until the per-form consent screen exists | **Decided** (founder: "maybe someone created a test account on live … just add a checkbox") |
| 2026-10-29 | Never submitted, whatever the permission: login (tested through test logins only), payment, sign-up / password and CAPTCHA forms, delete / cancel / log-out buttons; test phone numbers only from the range reserved for fiction, used whole | **Decided** |
| 2026-10-30 | API checks are passive (read from what the pages did; no extra request). Slow-endpoint thresholds are ours, so a slow endpoint is never a bug (one slow call → review, two → observation). The API inventory holds no values and no security details — secret fields, stack traces and credentials travel only as security findings, hidden from unverified requesters | **Decided** |
| 2026-10-30 | Performance under many users is a **concurrency test, not a load test**: reads only, saved test accounts only, live site ≤ 10 sessions / 20 req/s / 600 requests, staging ≤ 25 / 50 / 2,000, ≤ 4 min, stop on refusals or a failing round. A real ramp to a breaking point is not offered (on a live site it is indistinguishable from an attack); no competitor offers one in a paste-a-URL product either (competitor re-check 2026-10-29) | **Decided under founder delegation** (founder asked for many sessions + APIs at once; caps are ours — change them here) |
| 2026-10-30 | Test-record cleanup deletes through the record's own address (DELETE) after reading it back and finding Proov's test data — not through the UI (that needs the AI agent); a list address is never deleted; everything else is listed for the owner | **Decided** |
| 2026-10-30 | Video + trace are recorded only for pages with a confirmed bug (worst first, ≤ 8 per scan) — enough to watch and step through every bug without recording every page | **Decided** |
| 2026-10-30 | New finding category *privacy* (consent, trackers, privacy-policy link): scored under the Security area so existing scores do not shift, but **not** hidden from unverified requesters (it reveals nothing an attacker could use) | **Decided** |
| 2026-10-30 | Trackers count only when a request sends data (a collect / pixel endpoint) or a tracking cookie is set — a tag manager or pixel library that merely loads may be waiting for consent | **Decided** (precision: a "tracked before consent" bug must be provable) |
| 2026-10-30 | Browser test files run one at a time (as pipeline's do): each launches Chromium, and a dozen at once overran hook limits in the full gate | **Decided** |
| 2026-10-30 | `@playwright/test` and `@axe-core/playwright` are pipeline **dev** dependencies only — to run the generated project in a test and prove its bug tests fail and then pass; Proov itself still drives `playwright` directly | **Decided** |
| 2026-10-30 | Recorded flows: recorded by the owner in a server-side browser shown in the dashboard (no extension, no AI); replayed with the scan's write rules (writes with the owner's permission or on a test site); passwords never stored — flows start logged in as a saved test account; delete / cancel / log-out steps never replayed; a replay started from the dashboard writes nothing | **Decided** |
| 2026-10-30 | Per-subscriber AI allowance: what a subscriber's account spends on AI per billing period can never pass the allowance their plan price sets ("he can't pay $20 and use $50"); enforced before every model call, warning at 80%, AI steps stop at 100%, no overage without the owner's choice | **Approved** (founder) |
| 2026-10-30 | Tickets are created only when a person clicks the button of the finding they want a ticket for — no "send every open bug" and nothing automatic from scans or monitors; *Send again* (reopen a closed ticket whose problem is still found) is per finding too. The bulk send built on 2026-10-29 is removed | **Approved** (founder: "we should not create tickets before he clicks a button for the issue he wants") |
| 2026-10-30 | Two new opt-in tests, each a checkbox: **several users saving at once** (staging / test scans only, with "Submit forms with test data" — on a live site each form keeps one real entry per scan) and **rate limits** on login and password-reset forms (verified owners; the tick is the owner's written authorization, so the rule against rate abuse gets this one capped exception; made-up accounts only) | **Approved** (founder: "test write on database from multi sessions at the same time + check if they have rate limit"; "owner ticks it"; "it should be a checkbox too") |
| 2026-10-30 | Proov's own sign-in instead of a managed auth service (replaces 02 § Stack "managed auth"): scrypt passwords with Node's own crypto, hashed session cookies, one-time email links, hashed API keys — no new service, no new dependency, one test file that covers every route | **Decided** (Accounts plan, "build what you can without me"; open to the founder's review before hosting) |
| 2026-10-30 | Plan limits in code with placeholder numbers (Free: 10 scans a month, 25 pages, 1 monitor, no AI; Monitor $49: 100 / 100 / 3 / $9.80 of AI; Pro $149: 300 / 300 / 10 / $29.80; Team $499: 1,000 / 1,000 / 30 / $99.80; AI allowance = 20% of the price); one file to change | **Proposed** — the founder sets pilot prices (01 § Open decisions) |
