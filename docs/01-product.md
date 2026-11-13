# 01 — Product

Status: draft · 2026-10-27 · Owner: founder (solo) + Claude

## Contents

- [One line](#one-line)
- [Global core, regional packs](#global-core-regional-packs)
- [Why this can win](#why-this-can-win)
- [Who it is for](#who-it-is-for)
- [Site profiles: one engine, four packs](#site-profiles-one-engine-four-packs)
- [The promise: a go-live verdict](#the-promise-a-go-live-verdict)
- [What we sell](#what-we-sell)
- [Pricing hypotheses](#pricing-hypotheses)
- [Product principles](#product-principles)
- [What we will not do](#what-we-will-not-do)
- [Go-to-market for a solo founder](#go-to-market-for-a-solo-founder)
- [Open decisions for the founder](#open-decisions-for-the-founder)

## One line

Give us your website. Our agents walk it like a senior QA engineer — every page, form, flow, language and screen size — and hand you **only bugs we have proven are real**.

## Global core, regional packs

The engine is **language- and region-neutral**. What is specific to a market lives in **packs** that switch on from the site's locale and the customer's region:

| Pack | Covers | Status |
|---|---|---|
| **Arabic / RTL + MENA** | RTL and bidi, Arabic input and search, Hijri dates, Gulf payments (mada, STC Pay, Tabby, Tamara), Salla/Zid, Gulf hosting | Launch — our edge: no tool in our [competitor research](research/competitors/README.md) checks these |
| **English / US** | US formats (ZIP, states, +1 phones, MM/DD/YYYY, $), US payments (Stripe, PayPal, Apple/Google Pay, Shop Pay, BNPL), state sales tax display, **ADA/WCAG accessibility focus**, CCPA/CPRA privacy links, Shopify/WooCommerce/WordPress/Wix/Squarespace/Webflow | Launch (checks); US hosting when the first US customers arrive |
| Other locales (French, Turkish, …) | Structure checks from day one; full packs on demand | Later |

**Market order** *(recommendation, founder decides)*: build global-ready from day one; **sell in MENA first** (no automated competitor in our research, Arabic edge); **open US self-serve** whenever users arrive. In the US our edge is verified-only findings, a go-live verdict backed by them, the experience library and SMB/agency pricing — not Arabic.

## Why this can win

Source: [competitor teardown](../../shophawk/reports/AI%20QA%20agent%20competitor%20teardown.md) (2026-10-27).

| Market fact | What we do about it |
|---|---|
| Test *generation* is now free (Playwright 1.56 agents, coding agents). Octomind sold generation at $89–589/mo and shut down in 2026. | We do not sell tests. We sell **verified findings** and an honest health report. |
| An unverified LLM web agent reported bugs that were **85% false** (WebProber, arXiv 2509.05197). Competitors fix this with paid humans or don't publish a rate. | Verification is the product: deterministic checks, fresh-context reproduction, an independent verifier, a published false-positive rate. |
| None of the tools in our [competitor research](research/competitors/README.md) offers Arabic/RTL checks, MENA payment flows (mada, STC Pay, Tabby, Tamara) or Gulf hosting. | Arabic/RTL and Gulf hosting from launch; **one** Gulf payment aggregator at launch, more in Phase 4. |
| In the US the field is crowded, and nobody publishes a false-positive rate: Momentic's [QA Bench](https://momentic.ai/qa-bench) (updated 2026-11-12) gives only the share of real bugs its agent finds (19.3%). A go/no-go verdict is no longer ours alone: [Launch Auditor](https://www.producthunt.com/products/launch-auditor) gives one. | Same engine, English/US pack, verified-only findings, verdict, experience library, SMB pricing. |
| An agent run costs ~$0.34–$4 per 30 steps; the market pays ~$1 per run. | AI is the **last** tool, not the first. Deterministic detectors, template dedup and compiled replay carry most of the work. |
| Buyers fear lock-in (Octomind's cloud died; exported Playwright survived). | Recorded flows export as plain Playwright; reports use an open JSON schema. |

## Who it is for

| Segment | Pain | What they buy first |
|---|---|---|
| Small business with a landing page or company site (MENA and US) | Broken forms, broken mobile layout, broken Arabic or English content, slow site, accessibility risk — nobody checks | Free Quick Scan → one-time Audit |
| Web agencies (Gulf and US) building sites for clients | QA before hand-off is manual and skipped | Audit per client site; white-label report; agency plan |
| E-commerce (Salla, Zid, Shopify, WooCommerce, custom) | Checkout, payment methods, coupons, VAT / sales tax, product pages in every language | Audit + Monitor |
| SaaS / CRM / web apps (0–1 QA) | Every release risks a regression; too few QA people to cover it | Audit → **Feature test every sprint** → CI gate |
| Enterprise / government / banks (later) | Compliance, data residency, Arabic procurement | AI-off mode early; Managed + in-region / self-hosted (Phase 5) |

Hypothesis: agencies are the fastest channel for a solo founder (one relationship → many sites). Validate in pilots.

## Site profiles: one engine, four packs

The engine is the same for everyone. A cheap, AI-free **profiler** decides which **test pack** to run and how much AI budget the scan may use.

| Profile | Detected by (examples) | Pack adds | AI share (target) |
|---|---|---|---|
| **P1 Small page** | ≤ ~15 pages, no login, contact/lead forms | Detectors, form input design, mobile, RTL, links, SEO, CWV | Near zero — summary + doubtful findings only |
| **P2 Content site** | Many pages, few templates, blog/news/catalog | + template clustering, crawl coverage, hreflang/canonical, sitemap | Low |
| **P3 E-commerce** | Cart/checkout, product schema, payment scripts, platform fingerprint (Salla, Zid, Shopify, WooCommerce, Magento) | + Money tour (browse → cart → checkout), coupons, VAT/totals, payment sandbox profiles, order emails | Medium |
| **P4 App / SaaS / CRM** | Login wall, SPA routing, dashboards, CRUD forms, roles | + auth kit, CRUD and state-transition charters, roles, data round-trips, session expiry | Highest — and these customers pay most |

A site can carry more than one profile (a SaaS with a marketing site = P2 + P4). Each profile has a published coverage list so the customer knows exactly what was and was **not** tested.

## The promise: a go-live verdict

The customer's real question is **"can my site go live?"** (or, for a site that is already live, **"is my site healthy?"**). Every Audit ends with a verdict — **Ready**, **Ready with risks** or **Not ready** — computed by code against the published [go-live checklist](03-rulebook.md#14-go-live-readiness-checklist), which is the single source for the rules. Anything we could not test is shown as "not testable" and keeps the verdict at "Ready with risks" at best. Quick Scan gives a preview, never a verdict.

Coverage areas: business flows · functional · APIs · design · UI states · responsive · Arabic/RTL · accessibility · performance · passive security · SEO · content · emails · launch hygiene (SSL, redirects, DNS mail records, legal pages, analytics/consent).

**What the verdict is not** *(ours)*: a guarantee. It is a professional review against a published checklist with an explicit "not covered" list. Out of scope unless added later: load/stress testing, backend code review, active penetration testing, every real device. Wording in reports and terms must say "readiness review", never "certified" or "guaranteed".

After fixes, **Re-test** turns "Not ready" into "Ready" — see [02 § Re-test](02-architecture.md#re-test-and-change-detection).

## What we sell

| Offering | What it is | Engine levels used |
|---|---|---|
| **Quick Scan** (free) | Public pages only, passive, no form submission, capped pages, checklist **preview** (no verdict). On unverified domains, security and compromise details are hidden — only a count, "verify ownership to see them". Lead magnet. | L0 only (+1 small-model summary) |
| **Audit** (one-time, paid) | Whole site A–Z for the site's profile, logins, APIs, flow sessions, verified findings, evidence pack, two reports, go-live/health verdict, **2 re-tests within 30 days** *(hypothesis)*. | L0–L3 |
| **Feature test** (subscription — see below) | Test **one feature or change**, not the whole site, against the customer's acceptance criteria. Runs every sprint / release / PR. The recurring, "be your QA layer" product. | L0–L3 scoped to the change |
| **Monitor** (subscription, Phase 3) | Scheduled re-scans + replay of recorded flows; only *new* or *regressed* findings alert; history diff; compromise alerts. | L0 + replay; AI only on change/failure |
| **CI gate** (Phase 4) | Feature test wired into PRs: PR/preview-URL checks, one consolidated PR comment, silence on green. | Replay + L0; AI on failure |
| **Managed** (Phase 5) | A human reviews every S1/S2 before release, with an SLA. | All |
| **AI-off mode** (contract option) | Only AI-free checks and replay; nothing sent to any model — for buyers who forbid foreign AI processing. | L0, L1, replay |

### Feature test — be the QA layer

The honest promise: **take a team from 3 QA to 1, not to 0.** We cover regression, the obvious bugs, every language, every screen and every release; one human QA keeps the judgment work (is the UX good, does this match intent, which edge case matters). Claiming "fire all QA" is a lie that breaks the first time we miss something.

How it works — reuses the same engine, scoped to one change:
1. **Define the feature:** a short description + acceptance criteria, a ticket from Jira / Linear / GitHub, or just "test the new checkout". The acceptance criteria become Claims-oracle checks.
2. **Scope:** the pages, flows and APIs the feature touches (from the change, the brief and the page inventory) — not the whole site.
3. **Generate + run + verify:** input engine builds the cases, the agent runs them, the verification gate confirms them — same rules as an Audit.
4. **Report pass/fail per acceptance criterion**, plus any new bug and any regression the change caused in the scoped area.
5. **Every release:** re-run automatically (manual, schedule, deploy webhook, or PR). The experience library makes it sharper each sprint.

Who it's for: MENA companies with **0–1 QA**. The pitch is "we are your QA team; you approve." This is the recurring revenue engine; audits are the way in.

Every Quick Scan, Audit and Re-test delivers **two files** (Monitor runs send alerts and update the live report):
- **Owner report** — short PDF (≈2 pages) in the customer's language (Arabic or English, set per organisation), business language: verdict, score per area, top 5 problems with what each costs the business. Agencies can white-label it for their client (from Phase 2; the disclaimer cannot be removed).
- **Developer report** — full interactive report: every finding with steps, evidence, `curl`, traces, coverage, page tree; exports to JSON/CSV/Jira/Linear.

**Add-ons** (paid on top):
- **Fix guides** — detailed, platform-specific fix steps (Salla/Zid settings, WordPress/WooCommerce, Shopify, framework code examples).
- Later: fix-verification packages for agencies, "fix it for me" via partners.
- **Deep security testing** — documented but **not offered or sold for now** (hidden). See [06 § Deep security add-on](06-security.md#deep-security-add-on-not-offered-yet).

The core report always includes a **one-line generic fix hint** per finding (from templates, near-zero cost) — showing the issue is the product; detailed guidance is the add-on.

## Pricing hypotheses

All numbers below are **hypotheses to test in paid pilots**, not decisions. No source in the research measured MENA willingness to pay.

| Offering | P1 Small | P2 Content | P3 E-commerce | P4 App/SaaS |
|---|---|---|---|---|
| Quick Scan | free | free | free | free (public pages only) |
| Audit (one-time) | $99–199 | $199–499 | $499–1,500 | $1,000–3,000 |
| Monitor (per month) | $29–49 | $49–149 | $149–499 | $499–1,500 |
| **Feature test** (per month) | — | — | $199–699 | **$299–1,500+** |

Feature test is priced by **how many features/flows are under test and how often** (per release), not by site size — it competes with the cost of a QA salary, so it can carry the highest price. A team replacing 1–2 QA hires saves far more than the subscription.

Prices also scale with **size**: number of templates, roles and page cap (a 200k-page marketplace is not priced like a 15-page store). Restructured-area re-tests beyond the included allowance use credits.

Rules for pricing (ours):
- Every plan has a **hard AI budget per scan**; our cost can never exceed the plan's margin.
- Every subscriber also has a **monthly AI allowance set by what they pay** (founder, 2026-10-30: "he can't pay $20 and use $50"). Each plan fixes its AI allowance per billing period as a share of its price, so a subscriber's AI cost can never pass what the plan earns. It covers everything that spends AI on that account — scans, monitors, recorded-flow repairs, CI and MCP runs — and is checked in code before every model call, against a ledger kept per account and period (not per scan). At 80% the owner is told; at 100% the AI steps stop (the checks without AI keep running, and the report names what was skipped) until the next period, a plan upgrade, or a top-up the owner buys. Nothing is billed beyond the plan without the owner's explicit choice.
- *In code (2026-10-30):* the plans and their limits are one table, `packages/core/src/plans.ts`, with placeholder numbers until pilot prices are set (04 § Decision log); the AI allowance is 20% of the price, and Free has none. The ledger, the 80% email and the stop at 100% are built (04 § Accounts D).
- Exploration is priced per audit/session (AI-heavy). Replay is cheap and priced per run or included.
- Never bill heals as a penalty for UI churn.
- No unlimited-exploration plan under ~$600/mo (the Octomind trap).
- Local-currency pricing (SAR, AED, JOD, EGP; USD for the US) and invoice-based billing for B2B. US price points tested separately — the ranges above are MENA hypotheses.

## Product principles

1. **Proven or silent.** A finding reaches the customer only after it passes the verification gate. Doubtful items go to a clearly labelled "Needs review" section, never the bug list.
2. **Every bug says why it is a bug** — the oracle (standard, the site's own claim, inconsistency, regression) and its evidence.
3. **Tell the customer what we did not test.** Coverage map + "not covered" list in every report.
4. **Deterministic first, AI last.** Anything a rule can check, a rule checks.
5. **Safe by default.** On production we write nothing unless the customer ticks a specific permission, and then only once per form per scan; real payments never.
6. **Every language is first-class.** Global core, regional packs: Arabic/RTL and English/US at launch, both tested and reported with the same depth. Reports in the customer's language (Arabic or English; more later).
7. **No lock-in.** Flows export as Playwright; findings export as JSON, CSV, Jira, Linear.
8. **Cost is a feature.** Every scan shows its own budget used; we design so small sites cost us almost nothing.
9. **Understand the business before testing it.** Every project starts with a site brief the customer confirms; the business's own rules become tests.
10. **We tell you when it is really fixed.** Re-test replays every open bug, detects what changed, and retests restructured areas from scratch.

## What we will not do

- Active security attacks (payload injection, brute force, fuzzing auth) — passive indicators only. A deep-security add-on is **parked and not offered** ([06 § Deep security add-on](06-security.md#deep-security-add-on-not-offered-yet)).
- Active testing (form submits, logins, exploration) on a domain the customer has not verified they own.
- Sell "AI wrote your tests" as the value.
- Claim a bug from a weak oracle (taste, "users might prefer") — those are suggestions, labelled as such.

## Go-to-market for a solo founder

1. **Proof first.** Run Quick Scans on 30 Gulf/Jordan sites (passive, public pages only). Send the owner a short Arabic/English report with 3–5 real issues. The bugs are the pitch.
2. **Agencies.** Offer agencies a white-label audit for each site they deliver. One agency = many sites.
3. **Platform communities.** Salla / Zid merchant groups ("Is your checkout broken in Arabic on mobile?"); for the US, Shopify / WordPress / Webflow communities and app stores ("Is your store accessible and checkout-safe before launch?").
4. **Content.** Publish an "Arabic web quality index" — anonymised stats from scans (e.g. % of sites with broken RTL phone numbers). Cheap, shareable, builds authority.
5. **Founder is the human verifier** in early pilots: reviews every finding before it goes out. This builds trust and the labelled data we need to measure precision.
6. **Verification for non-technical owners:** platform apps (Salla / Zid / Shopify / WordPress) and "send instructions to my web person" — otherwise most small businesses could never get past passive mode.

## Open decisions for the founder

| Decision | Options | Needed by |
|---|---|---|
| Product name and domain | — | Phase 1 |
| Company country | Jordan / UAE / KSA / other — affects payments, our own invoicing and tax rules (e.g. e-invoicing if KSA), government sales | Before first paid pilot |
| Hosting region for MVP | UAE vs Bahrain vs KSA cloud region — verify availability and price; architecture is multi-region-ready from Phase 0 | Phase 0 |
| US hosting region | Add a US region when the first US customers sign up | When needed |
| Market order | Recommendation: MENA first, US self-serve open | Phase 1 |
| First payment aggregator to support | Moyasar (mada, STC Pay), Tamara, Tabby, HyperPay | Phase 2 |
| Pilot prices | From the table above | Phase 2 |
| Using ShopHawk as a benchmark target | Only with the company's written permission | Phase 2 |
| Marketing site built in Framer vs in code | Framer is faster; check its Arabic/RTL support first | Phase 1 |
| Legal wording of the verdict (terms of service) | Lawyer review in the company's country | Before first paid audit |
| Re-test allowance and window | e.g. 2 re-tests within 30 days | Phase 2 pilots |
| Platform apps to build first | **Decided 2026-10-28: Salla first, Zid second, Shopify / WooCommerce / WordPress later** — see [04 § Platform direction](04-roadmap.md#platform-direction-salla-first) | — |
