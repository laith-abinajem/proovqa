# Competitors — synthesis and what Proov adopted

Research date 2026-10-29. Detailed notes, with sources, are in the five files next to this one; QA.tech's app screens, flows and visual language are in the [QA.tech UX brief](qa-tech-ux.md) (38 screenshots in `qa-tech-ux/`), which shaped our dashboard. This page is the decision summary: who they are, where Proov is already stronger, which of their features Proov adopted (and where that code lives), and what is still theirs.

## Contents

- [Who they are](#who-they-are)
- [Side by side](#side-by-side)
- [What Proov adopted (built 2026-10-29)](#what-proov-adopted-built-2026-10-29)
- [Re-check 2026-10-29](#re-check-2026-10-29)
- [Where Proov is stronger](#where-proov-is-stronger)
- [Still theirs — and our plan](#still-theirs--and-our-plan)
- [Where not to compete](#where-not-to-compete)

## Who they are

| Company | One line | Notes |
|---|---|---|
| **Testers.ai** | URL-in cloud scanner: ~21–30 AI "testers" in parallel, 0–100 score, fix prompts, personas, peer benchmark | Closest to Proov. Its own public showcase reports contain false positives at confidence 9–10 (its injected audit scripts crashing, reported as the customer's bug; a "deal dates are in the past" bug that is provably wrong; CSP flagged without reading headers) — [testers-ai.md § 6](testers-ai.md#6-weaknesses-complaints-and-limits) |
| **QA.tech** | Agents test web apps from plain-English goals; a review agent sorts failures (bug / flake / outdated test / setup) and reruns to check itself | Not self-serve for real coverage (POC with IT allowlisting); no performance or security testing; axe-core without colour contrast, capped at 10 issues; Chromium only; pricing hidden since mid-2026 — [qa-tech.md § 6](qa-tech.md#6-weaknesses-complaints-and-limits) |
| **TestSprite** | MCP server + web portal + CLI: PRD → test plan → Python/Playwright tests in their cloud; fix prompts for coding agents | Functional E2E + API only (no a11y, performance, headers, RTL); LLM judge with reported false positives; opaque credit burn — [testsprite.md § 6](testsprite.md#6-weaknesses-complaints-and-limits) |
| **Momentic** | AI-native E2E framework (YAML tests in your repo, CLI, CI) + "Mo", an AI QA agent with a separate reproducer agent | Chromium only, simulators only; no a11y, performance, security headers or RTL in the docs — [momentic.md § 6](momentic.md#6-weaknesses-complaints-and-limits) |
| **QA Wolf** (added 2026-10-29) | Playwright tests written and kept by QA Wolf (managed service + platform): Firefox and WebKit, accessibility and page-speed assertions, network presets, real iPhones, record-a-flow (2026-10-28) | Clearest public price ($1 per web run). Strong on suites the customer keeps; no whole-site audit, Arabic contrast or verified-only reporting — [re-check § 5](recheck-2026-10-29.md#5-qa-wolf-new-to-the-table) |
| **Fix AI (YC F24)** | "AI agents that navigate websites like real users to find bugs" | **No longer a competitor**: the company pivoted to travel (BookMyFlight → Vaya); tryfix.ai is unreachable — [fix-ai-yc.md § 0](fix-ai-yc.md#0-identification-and-confidence) |

## Side by side

✅ built and tested in Proov today · 🟡 planned (phase) · — not offered. Competitor columns summarise the notes above.

| Capability | Proov | Testers.ai | QA.tech | TestSprite | Momentic |
|---|---|---|---|---|---|
| Paste a URL, no setup | ✅ | ✅ | — (POC) | partly (portal) | partly (Mo) |
| Every page discovered (robots, sitemap, links) and given a status | ✅ | partly | goal-focused | — | — |
| Screenshot of every page (phone + desktop) | ✅ | per flow | per run | per test | per run |
| Only reproduced bugs; doubtful results in "Needs review" | ✅ (deterministic re-runs) | LLM self-rating | review agent | LLM judge | reproducer agent |
| Accessibility incl. colour contrast | ✅ axe-core + own **Arabic/non-Latin contrast** check | ✅ | no contrast | — | — |
| Performance (lab Core Web Vitals) | ✅ | ✅ | — | — | — |
| Passive security (TLS, headers, cookies, mixed content) | ✅ | partly (header-blind) | — | — | — |
| Arabic / RTL / bidi checks | ✅ | — | — | — | — |
| Go-live verdict computed by code against a published checklist | ✅ | score | per-test verdict | pass/fail | pass/fail |
| Fix prompt per bug + "copy all" | ✅ | ✅ | — | ✅ | ✅ |
| "Why this might not be a bug" per finding | ✅ (fixed per rule — cannot hallucinate) | ✅ (LLM) | — | — | — |
| Exports: JSON, JUnit, CSV, Markdown issue, signed evidence zip; direct GitHub / Jira / Linear issues | ✅ | JSON/MD | issues | JSON | YAML/JUnit |
| CI gate with exit codes | ✅ `proov ci` | — | PR checks | ✅ | ✅ |
| MCP server for coding agents | ✅ `apps/mcp` | ✅ | — | ✅ | skills |
| Scheduled monitoring, alert only on change | ✅ email + Slack | — | weekly summary | schedules | CI |
| Expiring, revocable share links | ✅ | public report URLs | — | — | — |
| Plan preview with time estimate before running | ✅ | plan draft | — | — | — |
| Bot identity page + robots.txt opt-out honoured | ✅ `/bot` | — | bot page | — | — |
| Test behind a login with saved test accounts (roles, encrypted, re-login on expiry) | ✅ | ✅ | ✅ | ✅ | ✅ |
| Plain-English flow tests (checkout, sign-up) | 🟡 Phase 2a (needs AI key) | ✅ | ✅ | ✅ | ✅ |
| Safari's engine (WebKit) and Firefox on the key pages | ✅ | — | — | — | — (QA Wolf has both since 2024) |
| Native mobile apps | 🟡 Phase 5 | iOS ext. | emulators | — | simulators |

## What Proov adopted (built 2026-10-29)

| Feature | Taken from | Proov's version (stronger how) | Code |
|---|---|---|---|
| Fix prompt per bug + bundle | Testers.ai, TestSprite, Momentic | Built from the reproduced evidence and fixed rule hints, not free LLM text; includes "keep RTL and mobile working" and a verify step | `packages/pipeline/src/exports.ts` |
| "Why this might not be a bug" | Testers.ai | One honest counter-argument per rule, Arabic + English, deterministic | `packages/pipeline/src/doubts.ts` |
| Exports (JSON, JUnit, Markdown issue, evidence zip) | TestSprite, Momentic | Evidence zip carries a SHA-256 manifest of every file (tamper-evident) | `packages/pipeline/src/exports.ts`, `apps/api/src/routes/exports.ts` |
| CI command + exit codes | TestSprite, Momentic | `--fail-on not-ready\|S1…S4\|never`; accepted risks never fail a build | `apps/cli`, `packages/client` |
| MCP server | TestSprite, Testers.ai (CARBON) | start_scan → wait_for_scan → get_fix_prompt loop; tool errors returned as readable results | `apps/mcp` |
| Change-only alerts on a schedule | QA.tech (weekly summary), Momentic | Alerts only on new / returning bugs or a verdict change; each scan alerts once; atomic claims so two workers never double-run | `packages/pipeline/src/monitor.ts`, `apps/api/src/routes/monitors.ts` |
| Share links | Testers.ai (public reports) | Expire (1–90 days), revocable, view-counted, only the token hash stored, **never include security details** | `packages/pipeline/src/share.ts`, `apps/api/src/routes/share.ts` |
| Plan preview + estimate | TestSprite (asked for by reviewers), Testers.ai | Shows every page, its template and whether it gets the full or light pass, plus minutes — before any scan | `packages/pipeline/src/plan.ts` |
| Effort presets | Testers.ai toggles, Momentic | Quick / Standard / Deep, the same numbers in the dashboard, CLI and MCP | `packages/client/src/index.ts` (`PRESETS`) |
| Bot identity page | QA.tech | States exactly what ProovBot does; `User-agent: ProovBot` + `Disallow: /` makes Proov refuse the scan | `apps/marketing/site/bot.html`, `packages/crawler/src/robots.ts` |
| Customer to-dos for blocked coverage | QA.tech (setup problems as a verdict class) | "What we need from you": test account, staging with test payments, domain verification, Deep scan | `packages/pipeline/src/todos.ts` |

## Re-check 2026-10-29

Full note with sources: [recheck-2026-10-29.md](recheck-2026-10-29.md). What changed:
- **QA.tech** now publishes a price (Starter $89/mo, 50 credits) and runs scheduled automations over MCP and its API — "weekly summary" above undersells it.
- **QA Wolf** joins the field. Proov is no longer the only one with Firefox / Safari's engine, nor with performance and accessibility checks — but QA Wolf asserts them inside tests the customer pays to keep; Proov audits every page automatically, checks Arabic contrast and reports only reproduced findings.
- **Momentic**'s pages disagree on whether Mo is live or in private beta.
- **Fix AI** is still a travel company.
- **Load / concurrency:** no competitor shows real many-users testing in a paste-a-URL product — open ground; Proov now has a capped, read-only *Many users at once* test ([04 decision log](../../04-roadmap.md#decision-log)).

Gaps closed from this list on 2026-10-30 (no AI key needed): API inventory + passive API checks; many users at once; test-record cleanup; video + trace evidence; visitor settings (dark mode, reduced motion, a phone on slow 4G, **a visitor in Saudi Arabia** — Arabic settings and Riyadh time, judged against English settings, which the others only emulate); consent and trackers before consent; AI-search readiness; page speed against the site's last scans; MCP tools for scans, monitors, flows, evidence (screenshots as images) and tracker issues; **record a flow by clicking**, replayed in every scan; a Playwright project download; pull-request previews (`proov ci --baseline --new-only --summary`); a status badge; a site map; the third-party outage check; wrong-type uploads; **front-end libraries with published advisories**; Teams alerts (Workflows webhooks); **API testing from the site's own API description** (OpenAPI / Swagger, JSON or YAML: login not enforced, server errors, answers that differ from the description). Still open without the key: forced colours, test-management sync, a live view of the browser; need hosting or a provider: a localhost tunnel, SMS codes, timing from a Gulf region. Need the key: plain-English flows, AI failure investigation, spec-steered tests, chat over results.

## Where Proov is stronger

1. **Verified findings, measured.** Every planted bug in the bug zoo must be caught and every clean trap must stay silent — checked end to end on every CI run (`packages/pipeline/src/bugzoo.e2e.test.ts`). Testers.ai's own showcase shows what happens without this.
2. **Breadth in one pass:** accessibility, Arabic contrast, performance, responsive, passive security, SEO, go-live hygiene and broken links — none of TestSprite, Momentic or QA.tech document most of these.
3. **Arabic / RTL first** — no competitor has it.
4. **Honest coverage:** every page has a status; checks that could not run are listed as untested, never as passed.
5. **Safe on production:** writes are blocked inside the browser while clicking; destructive buttons are skipped; the owner can opt out in robots.txt.

## Still theirs — and our plan

| Their strength | Our plan |
|---|---|
| Plain-English flow tests (login, checkout, onboarding) | Agent flow pass — Phase 2a, needs the Claude key ([04 Roadmap](../../04-roadmap.md#phase-2a--audit-core-weeks-714)) |
| Test inboxes, OTP, TOTP, SSO sessions (QA.tech, TestSprite) | Password logins per role, authenticator-app (TOTP) codes, email codes / magic links to a Proov inbox address, pasted sessions for SSO-only sites, firewall bypass header and staging password are built (`packages/auth-kit`, `packages/pipeline/src/site-access.ts`); the hosted inbox needs mail on proovqa.com |
| Personas and peer benchmark (Testers.ai) | After the experience library has enough scans — Phase 3 |
| Knowledge graph of the app (QA.tech) | Site brief + page inventory already cover the base; graph view later |
| PR checks on preview deployments | Phase 4 (the CLI already gives the CI contract) |
| Record a flow by clicking (QA Wolf, 2026-10-28) | Worth building before the AI key: a recorder that saves role/label locators, replays in a clean browser, runs in scans and monitors under the write guard |
| Tunnel to localhost / private networks (Testers.ai, TestSprite, Momentic) | With hosting: `proov tunnel` opened by the owner with a token; the private-address block stays on for everything else |
| Self-healing test suites in the repo (Momentic) | Not our product — see below |

## Where not to compete

Momentic is years ahead on test-suite depth (caching, heal PRs, failure classification). Proov sells the **verified report and the go-live verdict** for the whole site, and borrows their reproducer and evidence ideas — not their YAML framework.
