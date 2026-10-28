# Build status

Updated 2026-10-28. The [plan](docs/) is the source of truth; this maps it to code.

**Honest summary:** all the *pure logic* that needs no browser, database or API key is **built and tested** (9 packages, 78 tests, CI green). The parts that are only real against **Playwright + Postgres + a Claude key + real sites** are **scaffolded with interfaces** and get wired on the server. Moving to the server is *wiring and validation*, not writing from scratch.

## Built and tested (no cloud/keys needed)

| Package | What it does | Tests |
|---|---|---|
| `@proov/core` | Enums, Finding schema + validator (weak-oracle, reproductions, evidence rules), `computeVerdict` | 15 |
| `@proov/safety` | Network guard (SSRF + default-deny prod writes + GraphQL mutations), action guard (destructive EN/AR, per-form permission), submission caps | 17 |
| `@proov/ai-gateway` | Redaction (canary-safe), budget ledger (never-exceeded), AI-off mode, stub client | 13 |
| `@proov/detectors` | HTML L0 detectors: SEO, content/placeholder, RTL+bidi, forms/keyboard+labels, passive-security headers — **proven against the bug zoo** | 8 |
| `@proov/inputs` | ISTQB input engine (equivalence + boundary value analysis) | 6 |
| `@proov/verify` | Domain-ownership logic: token, method/scope rules, shared-host refusal, active-test gate (re-check + HTTPS cert) | 8 |
| `@proov/report` | Bilingual (AR/EN) HTML report renderer, **escapes all site content** (no stored XSS) | 4 |
| `@proov/db` | Postgres schema (Drizzle) for Phases 0–2 + enum drift guard | 4 |
| `@proov/tokens` | One token source → CSS variables (dark + light) | 3 |
| `bugzoo/p1-small` | First seeded site + expected findings | — |
| CI + boundaries | GitHub Actions (typecheck+test+boundaries), package-dependency guard | — |

## Scaffolded / pending server (needs browser, DB, key, or real sites)

| Area | Needs | Plan ref |
|---|---|---|
| `@proov/browser` — Playwright session, capture (video/trace/HAR), action executor with placeholder secret injection | Playwright (browser binaries) | 02 § agent loop |
| Browser-only detectors — axe (a11y), Lighthouse (perf), responsive matrix, design consistency, visual/RTL mirroring | Playwright + axe-core + Lighthouse | 03 § 7 |
| `@proov/crawler` — discovery, template clustering, SPA routes, element inventory | Browser | 02 § page-by-page |
| `@proov/agent` — charter planner + explorer loop (observe→decide→guard→act→check) | Browser + AI key | 02 § agent loop |
| `@proov/verifier` — reproduction in fresh contexts, independent verifier, dedup, history | Browser + AI key | 03 § 5 |
| `@proov/api-testing` — observed-traffic inventory, passive + active API checks | Browser (HAR) | 02 § API |
| `@proov/experience` — pattern abstraction, matching, promote/retire | AI key + data | 02 § experience |
| `@proov/replay` — flow compile + replay + heals | Browser | 02 § record/replay |
| `apps/gatekeeper` — isolated first-contact service | Isolated network + reputation API | 02 § gatekeeper |
| `apps/parser` — isolated upload/download parser | Isolated worker | 06 § C10 |
| `apps/api`, `apps/worker`, `apps/web`, `apps/admin`, `apps/marketing` | Postgres, object storage, hosting | 02 § code structure |
| Postgres job queue + migrations | Live Postgres (`DATABASE_URL`) | 04 Phase 0 |
| Real Claude client (replaces the stub) | Claude API key | claude-api |
| Payments, SMS OTP, SSO, platform apps, CI gate, monitor, managed | Sandboxes, providers, platform programmes | Phases 2–5 |

## To move to the server

1. **Local first:** `DATABASE_URL` to a Postgres → generate + run migrations; `pnpm --filter @proov/browser exec playwright install chromium` → wire `@proov/browser`; a Claude key → swap the stub client. Then build `apps/worker` to run the pipeline end-to-end on the bug zoo (the Phase 0 exit criterion).
2. **Then DigitalOcean (Frankfurt):** managed Postgres, Spaces (object storage), containers for api/worker/gatekeeper; domains (proovqa.com + scanner domain); secrets in a manager.
3. Everything above is built so these steps are configuration + wiring, with the logic already tested.
