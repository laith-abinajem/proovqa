# 02 — Architecture

Status: draft · 2026-10-27 · Decisions marked **(decision)** are proposals until the founder approves them.

## Contents

- [Design goals](#design-goals)
- [System overview](#system-overview)
- [The scan pipeline, end to end](#the-scan-pipeline-end-to-end)
- [Stage details](#stage-details)
- [Page-by-page testing](#page-by-page-testing)
- [The agent loop](#the-agent-loop)
- [Cost control: the AI ladder](#cost-control-the-ai-ladder)
- [Auth kit](#auth-kit)
- [Payments](#payments)
- [API testing](#api-testing)
- [Re-test and change detection](#re-test-and-change-detection)
- [Experience library (learning loop)](#experience-library-learning-loop)
- [Safety layer](#safety-layer)
- [Data model](#data-model)
- [Tech stack](#tech-stack)
- [Code structure](#code-structure)
- [Infrastructure and regions](#infrastructure-and-regions)
- [Security and privacy](#security-and-privacy)
- [Observability of our own system](#observability-of-our-own-system)
- [Hard cases and how we handle them](#hard-cases-and-how-we-handle-them)
- [Rules enforced in code](#rules-enforced-in-code)

## Design goals

| # | Goal | Measured by |
|---|---|---|
| G1 | Every reported bug is real | Precision on the real set (review console) + recall on the missed set and mutations — see [04 roadmap](04-roadmap.md#quality-measurement) |
| G2 | Cover every site type with one engine | Profile packs P1–P4; coverage map per scan |
| G3 | Small sites cost almost nothing in AI | AI cost per scan, per profile (budget ledger) |
| G4 | Safe on production | Zero real orders / payments / emails / deletes from our agents |
| G5 | Global core, regional packs | Any language/region works on the core; Arabic/RTL + MENA and English/US packs at launch; reports in the customer's language |
| G6 | One person can run it | Few services, one database, one queue, managed infra |
| G7 | No lock-in | Playwright export, open JSON report schema |

## System overview

```
                 ┌──────────────────────────────────────────────┐
  Customer ───▶  │ Web app (dashboard, reports, settings)       │
                 └───────────────┬──────────────────────────────┘
                                 │ REST/JSON
                 ┌───────────────▼──────────────────────────────┐
                 │ API (auth, projects, scans, findings, billing)│
                 └───────┬───────────────────────┬──────────────┘
                         │ jobs                  │ reads/writes
                 ┌───────▼───────┐       ┌───────▼─────────┐
                 │ Job queue     │       │ PostgreSQL      │
                 │ (in Postgres) │       │ (all metadata)  │
                 └───────┬───────┘       └───────▲─────────┘
                         │                       │
        ┌────────────────▼───────────────────────┴──────────────┐
        │ Scan workers (Docker, one browser context per job)     │
        │  profiler · crawler · detectors · explorer agent ·     │
        │  input engine · verifier · reporter · replayer         │
        │        │                 │                │            │
        │   Safety layer      AI gateway       Budget ledger     │
        └────────┬─────────────────┬────────────────┬───────────┘
                 │                 │                │
        ┌────────▼──────┐  ┌───────▼───────┐ ┌──────▼───────────┐
        │ Object store  │  │ LLM provider  │ │ Test inboxes,    │
        │ (videos,      │  │ (via gateway: │ │ TOTP, SMS (Ph4), │
        │ traces, HAR,  │  │ cache, routing│ │ payment sandboxes│
        │ screenshots)  │  │ redaction)    │ │                  │
        └───────────────┘  └───────────────┘ └──────────────────┘
```

Deployable parts: **web app** (customers), **admin** (internal: review console, kill switches), **API**, **Gatekeeper** (isolated first contact with any new site — see [Gatekeeper](#gatekeeper-first-contact-service)), **workers**, **parser** (isolated, no network: uploads and downloads), **Postgres** (+ object storage). The Gatekeeper and parser sit outside the diagram's network on purpose. Everything AI goes through one **AI gateway** module so cost, caching, redaction and model routing live in one place.

## The scan pipeline, end to end

```
 0 Intake ─▶ 1 Gatekeeper + pre-flight ─▶ 2 Ownership & consent ─▶ 3 Profile ─▶ 4 Site brief
   ─▶ 5 Page inventory (+ customer confirms) ─▶ 6 Page pass (page by page) ─▶ 7 Flow pass (agent sessions) ─▶ 7b Experience round
   ─▶ 8 Triage (self-blame) ─▶ 9 Verify (reproduce + independent verifier) ─▶ 10 Dedup & history
   ─▶ 11 Review (when the tier requires it) ─▶ 12 Report + verdict ─▶ 13 Record flows ─▶ 14 Replay / monitor / re-test
```

| Stage | Input | Output | AI? |
|---|---|---|---|
| 0 Intake | URL(s), environment, credentials, **scan type (audit / feature test)**, for feature test: the feature description or ticket + acceptance criteria, permissions, locale config | Project + scan config | No (small model only to parse a ticket into criteria) |
| 1 Gatekeeper + pre-flight | URL | Safety verdict; **per-area** blockers (bot wall, CAPTCHA, login fails, unreachable) → full, partial or no scan | No |
| 2 Ownership & consent | Domain, platform app, attestation | `verified` (re-checked every active scan) or `unverified` → passive-only; consent record | No |
| 3 Profile | Homepage + sample pages | Profiles (P1–P4), platform, locales, auth wall, SPA flag, production signals, budget | No (rules) |
| 4 Site brief | Text of key pages + intake answers | Business summary, user types, ranked critical flows, **business rules** (→ Claims checks); customer confirms | Small model, once per project, cached |
| 5 Scope | **Audit:** full page inventory (crawl, SPA routes, per-role, customer additions). **Feature test:** only the pages, flows and APIs the feature touches (from the change set, the acceptance criteria, the brief and the prior inventory) | Scoped inventory, template clusters, representatives, API endpoints | No |
| 6 Page pass | **Light** checks on every page; **full** checks + element-by-element on representatives and critical pages | Page result cards, element coverage | No for detectors; small model only to label unclear elements/fields |
| 7 Flow pass | Flow charters (planned once per scan) over already-tested pages | Session sheets, step checks, candidates, recorded flows | Small model; strong model on escalation |
| 7b Experience round | Patterns from the [experience library](#experience-library-learning-loop) matched to this site | Extra targeted checks/charters; candidates | Pattern checks are code where possible; charters use the small model |
| 8 Triage | Candidate | `agent-error` (logged) or `site-candidate` | Rules first, small model second |
| 9 Verify | Site candidate | `confirmed` / `needs review` / `unconfirmed` + evidence pack | Replays are code; verifier = separate model call |
| 10 Dedup & history | Confirmed findings | Fingerprints; `new` / `existing` / `fixed` / `regressed` | No |
| 11 Review | Findings per tier rules ([Review console](#review-console-internal)) | Approved / rejected / edited | Human |
| 12 Report + verdict | Findings, checklist results, coverage | **Audit:** owner PDF + developer report + go-live/health verdict. **Feature test:** pass/fail **per acceptance criterion** + new bugs + regressions in scope. Both: verdict/result computed by code | Small model writes summaries only (batch) |
| 13 Record flows | Successful explored paths | Playwright flow files with intent + assertions | No |
| 14 Replay / monitor / re-test | Flow files, schedule, triggers | Pass/fail, heal proposals, new findings, fix report | AI only when a step fails or an area is restructured |

**Two depths of checks** (cost and politeness on big sites):

| Set | Runs on | Contents |
|---|---|---|
| **Light** | Every page in the inventory, **one** viewport (phone, 390px) and the page's own locale | Status/redirects, console and page errors, failed first-party requests, links on the page, title/meta/h1/canonical, RTL basics (`dir`/`lang`, digit system), placeholder/garbage text, **per-instance data checks** (price present and well-formed, ar/en field parity where a pair exists, images load), compromise indicators |
| **Full** | Template representatives (2–3 per cluster), critical pages from the brief, pages that differ notably from their template | Full viewport matrix × locales, axe, Lighthouse, design consistency, UI states, responsive, full RTL, element-by-element, WebKit pass at phone width |

## Stage details

### Gatekeeper (first-contact service)

The first and only part of our system allowed to touch a site we have not seen before.

```
 URL ─▶ API ─▶ Gatekeeper (isolated) ─▶ verdict ─▶ API ─▶ scan workers (only if safe)
                   │
                   └─ no DB, no secrets, no route to our network, throwaway browser
```

- Runs as its **own deployment** in its own isolated network (ideally its own cloud account); destroyed and recreated often.
- Steps: strict URL validation → DNS resolve + private-IP check → reputation lookup (target + redirect chain) → one page load in a throwaway sandboxed browser with downloads disabled → observe redirects, download attempts, suspicious/obfuscated scripts, cryptominers, bot protection, CAPTCHA, login wall.
- Returns only a small verdict: `safe` / `unsafe` (reason) / `blocked` (bot wall, CAPTCHA, unreachable) + basic facts (final URL, status, TLS ok). No page content leaves it except these facts.
- Runs again whenever a project's domain changes, and periodically on Monitor projects (a site that becomes compromised later is caught).
- The pre-flight check calls the Gatekeeper first.

### Ownership & consent

**Verification methods** (any one):

| Method | For | Rule |
|---|---|---|
| DNS TXT record | Own domains | Token unique per project |
| `<meta>` tag | Sites with editable `<head>` | Accepted **only** in the root page's `<head>` — never in body or user content |
| File at `/.well-known/<token>.txt` | Self-hosted sites | Exact path, no redirect |
| **Platform app** (Salla / Zid / Shopify app, WordPress plugin) | Platform stores and non-technical owners | Installing our app proves store ownership, for owners who cannot add a tag themselves. *Hypothesis: platform app programmes allow this — verify each before Phase 2.* |
| "Send to my web person" | Non-technical owners | We email the owner's developer/agency the exact steps; status visible to the owner |

**Verification rules:**
- **Re-checked before every active scan** (incl. Monitor runs), by the method the site was verified with; if the token is gone or the domain changed hands, the scan is passive and its report tells the owner to verify again.
- **Scope:** verifying a site covers its own host and that host's subdomains (`shop.example.com` covers `ar.shop.example.com`, not `blog.example.com`). A store on a shared platform domain (`mystore.salla.sa`, `user.github.io`) is verified like any site, by a tag or file on its own address, which only its owner can place; it covers that store, never the platform or its other stores.
- Active testing requires **HTTPS with a valid certificate for the verified hostname** (stops pointing a verified domain's DNS at someone else's server).
- Sibling locale hosts (`ar.example.com`) are added to the project's allowed domains and verified with the parent.

**Unverified domain** (Quick Scan, outreach): passive only — load pages, read DOM, run light/full detectors, no form submits, no logins, polite crawl rate (≤ 4 parallel requests), honour `robots.txt` (a `User-agent: ProovBot` group wins over `*`; every `Disallow` path is obeyed; `User-agent: ProovBot` + `Disallow: /` makes us refuse the scan; a blanket `Disallow: /` for all bots is reported as a staging leftover rather than obeyed, because the requester asked for a check of that site), our user agent with a contact URL (`/bot` explains it). **Security indicators and compromise details are never shown to an unverified requester** — only a count ("3 security issues found — verify ownership to see them"). Full details go only to a verified owner or through the private outreach channel.

**Environment type:**
- `production` (safe mode forced on) or `test/staging` (safe mode configurable).
- Declaring `test/staging` requires an **attestation** stored in the consent record. The profiler looks for production signals (live payment keys, indexable apex domain, real analytics IDs, real-looking customer data); if found, the environment is treated as production until the customer confirms in writing.
- Even on test environments, mutation caps apply (see [Production permissions](#production-permissions-customer-checkboxes)).

### Profiler (AI-free)

Signals, each a small deterministic check:
- Page count estimate (sitemap size, link fan-out).
- Forms: count, type (search, contact, newsletter, login, signup, checkout, CRUD).
- Auth wall: login form on root or redirects to `/login`; password fields.
- Commerce: cart/checkout links, `Product`/`Offer` schema.org, payment SDK scripts (Moyasar, Tamara, Tabby, HyperPay, Checkout.com, PayTabs, Stripe, PayPal, Shop Pay, Square, Braintree, Klarna, Afterpay).
- Platform fingerprint: Salla, Zid, Shopify, WooCommerce, Magento, BigCommerce, WordPress, Wix, Squarespace, Webflow, Next.js, Nuxt, React SPA, Angular.
- Locales: `lang`, `dir`, hreflang, language switcher, sibling locale hosts, text ratio per language (Arabic, English, French, …).
- SPA: History API routing, client-side rendering.
- Production signals (live payment keys, analytics IDs, indexable apex) — used by the environment check.
- User-generated content regions (reviews, listings, comments) by template position — excluded from content-quality findings, PII masked in evidence.

Output: profiles, platform, **site locale config** (locale set, primary locale, market/region, weekend days, currency and decimals, address/phone/date formats, tax model — VAT or US sales tax — confirmed in the brief, never hard-coded), **packs to enable** (e.g. Arabic/RTL + MENA, English/US), auth flag, **scan budget** (AI tokens, browser minutes, pages, sessions) from the plan × profile × size table.

Platform fingerprint unlocks **platform packs**: known checks per platform (e.g. Salla/Zid checkout steps, WooCommerce cart fragments). Cheap knowledge, zero AI.

### Site brief (understand the business)

- **Inputs:** text (not screenshots) of the site's key pages, found by link text and URL patterns in the site's locales (about/من نحن/à propos, pricing/الأسعار/tarifs, FAQ/الأسئلة الشائعة, shipping/الشحن/livraison, returns/الاسترجاع/retours, terms/الشروط/conditions); plus a short intake: what you sell, who your users are, your 3 most important flows, rules we must know, what we must never touch, **bugs you already know about** (missed set), test-user email addresses (we generate them — see [Auth kit](#auth-kit)), and whether your staging sends real email.
- Page text is **untrusted**: injection-like text is stripped and flagged before the extractor sees it (see [06 § C2](06-security.md#c2-the-ai-agent-cannot-be-turned-against-the-customer)).
- **Output (structured):** business summary · user types · critical flows ranked (drives charter order and finding priority) · **business rules** as testable statements (e.g. `free_shipping_threshold: 200 SAR`, `vat: included 15%`, `delivery: 2–4 days`, `min_order: 50 SAR`) · glossary (product terms in AR/EN).
- **Customer confirms** the brief before an Audit (edit in 2 minutes). Unconfirmed briefs are used for ordering only, never as a bug oracle.
- Each confirmed business rule becomes a **Claims-oracle check** in the relevant charter.
- Re-generated when key pages change; **changed rules need re-confirmation** before they are used as an oracle again.

### Discovery and clustering (feeds the page inventory)

- Crawl sources: sitemap(s), internal links, SPA route capture (History API + link handlers), nav menus, footer, search results page.
- **Template clustering** (the biggest cost saver on large sites): cluster pages by URL pattern (`/product/:slug`) + DOM skeleton fingerprint (simhash of the tag/class tree with text removed). **Full** checks on 2–3 representatives per cluster; **light** checks (incl. per-instance data checks) on all pages up to the page cap.
- Change detection uses the **skeleton fingerprint + non-personalised regions**, not the full content hash, so personalised or logged-in pages don't look "changed" on every run.
- State abstraction for apps: a state = (route pattern, key visible components, modal open?) — so infinite lists, calendars and paginations don't explode the state space.
- Caps: max pages, max depth, max states; reported in the coverage map.

### Detectors (L0, deterministic)

Light subset on every page; full set on representatives and critical pages (see **Two depths of checks** above). Full rules in [03 rulebook § Detector rules](03-rulebook.md#7-detector-rules).

| Detector | Tooling |
|---|---|
| Accessibility | axe-core (WCAG 2.0/2.1/2.2 A+AA tags, `target-size` enabled) |
| Console / page errors / failed requests | Playwright listeners |
| Broken links & assets | HEAD→GET checker, anchor targets |
| Performance (lab) | Lighthouse (mobile + desktop, ≥3 runs, median) |
| Passive security indicators | Response headers, cookies, mixed content, SRI, exposed source maps/secrets (regex + entropy), version banners |
| SEO | Titles, meta, h1, canonical, hreflang, robots, status codes, redirect chains |
| Responsive | Viewport matrix: overflow, clipped/overlapping text, tap targets; touch emulation, portrait/landscape; **Playwright WebKit at phone width** (✅ built: the key pages re-checked as an iPhone in Safari's engine, plus Firefox at desktop size — script errors, failed requests, pages that do not load, overflow, that engine's screenshot; a finding seen only there says "Seen only in Safari (WebKit), not in Chrome"; an engine that cannot start is listed as not covered); real iOS Safari listed as "not covered" |
| Design consistency | Computed styles across pages: count of unique colors / font sizes / spacing values, off-scale values, mixed font families, inconsistent component styles (buttons, inputs, cards); image quality (stretched, pixelated, wrong aspect, oversized files); favicon, social preview (OG) image |
| UI states | Hover, focus, active, disabled, loading, empty, error states present and distinct; modals close (Esc, close button, outside click) and return focus; toasts readable and dismissible; no dead buttons |
| Design vs Figma (Phase 4) | Customer links Figma frames; screenshot-to-frame comparison per viewport → strong Claims oracle |
| Go-live hygiene | SSL valid + days to expiry; http→https and www/apex redirects; staging leftovers (`noindex`, test payment keys, basic auth, "staging"/"test" text, debug banners); SPF/DKIM/DMARC DNS records; privacy policy and terms pages exist; custom 404/500 pages; analytics and cookie consent present |
| RTL / Arabic | `dir`/`lang`, bidi isolation, digit consistency, LTR-only tokens (phones, IBAN, emails) in RTL, mirrored nav/chevrons (geometry), truncation side |
| Content | Placeholder text (lorem ipsum, `undefined`, `NaN`, `[object Object]`, `{{var}}`), broken images, empty states |

### Flow charter planner

- Deterministic first: each profile pack contributes default charters (e.g. P3 → Money tour: browse → product → cart → checkout until the payment step).
- Forms get **input-design charters** from the input engine (see [03 § Test design](03-rulebook.md#3-test-design-choose-inputs-deterministically)).
- A small model ranks and fills gaps once per scan, given the inventory summary — never raw HTML.
- Every charter has: target, mission, budget (steps, tokens, minutes), safety class, and the SFDIPOT element it covers.

### Flow pass (agent sessions)

See [The agent loop](#the-agent-loop).

*Built 2026-11-04 (`packages/pipeline/src/journeys.ts`, `checks-run.ts`, scan step 4c4):* the profile's default charters (P3 money tour to the checkout, P4 the app behind the first test login) are ranked and completed by the strong model to at most three journeys; each is walked by the change tester (observe the accessibility outline → one step → the replay's guard → act), and the steps that worked are replayed fresh as the verdict (twice before a failure counts). What a step would set off is read from the page itself (`packages/replay` `inspect`: the control's role and accessible name), never from the AI's step, on two levels. Deleting, cancelling and logging out look only at what the step itself presses, by the name a person reads (the control clicked, or the button Enter would set off), everywhere; so a form at `/tools/remove-background` or a tooltip saying "Cancel anytime" stays testable. A caller's own rule (`ReplayOptions.refuse`) also sees what describes the control and its form (a tooltip, a label, the form's name and address, its other buttons), and the journeys' `journeyRefusal` uses it: a journey never pays, orders, books or creates an account, and leaves a form holding such a button untouched. A pass is reviewed by a separate small-model call (`judgeCheck`): steps that reached the result another way are *not verified*. A journey that fails twice is `journey-failed` (S2) and fails the go-live row *Critical flows complete*. Not yet: payment sandboxes, sign-up, CRUD round trips.

*Asking the owner, built 2026-11-15 (`packages/pipeline/src/questions.ts`, scan steps 4c4 and 4e2):* a scan started from the dashboard (`ScanOptions.ask`, set by `POST /api/scans` for a session, never for a key) gives the journeys of its first round that are not proved, for a reason other than Proov's own, to the strong model, with what the step tester said it needs (its `{"need": …}` move). The model writes up to three questions; code drops any that ask for a secret or for leave to pay, delete, sign up or log out. Most questions come first, right after the logins (2026-12-04): `placeQuestion` when Scout chose the organization by itself on a test scan, and up to three the strong model writes from what Scout saw (`foreseeQuestions`: the app, the pages, the start of each screen and the lines each press brought up, dialogs first, `ScoutScreen.lines`, `ScoutState.lines`), each with two to four answers to pick and for no journey in particular. The scan waits for them, up to `ANSWER_WAIT_MS` from the ask, before the journeys and the forms (scan step 4b9, `ask`): the first round of journeys is planned and walked with those answers as `<owner>` data, and an organization named there as the place the scan is in lifts the hold, so both send their test data in this scan. The organization question offers the place chosen and the account's other places on its chooser to pick (`placesAmong` over `ScoutResult.elsewhere`, at most four). Another of them named there is gone into before the journeys and the forms (`moveInto`, 2026-12-05): the account signs in afresh (`RoleSession.fresh`, password logins only), the AI takes it into the named place, which counts only when confirmed by the page's words (`named`), its way in becomes the login's for every later re-login, the first place joins the places no test may press (that list is shared by every login, so nothing is taken off it), and the places pass signs the account back in there when it ends; the pages tested before that were seen in the first place, and the note says so. Guards, from an independent attempt to break it: the hold lifts only when no other login is still in a place nobody named (`heldAll`), as forms and journeys are not sent login by login; the move is refused when the named place lands at another address than the first (`sameAddress`, which counts any part after `#`, as `#beta` may be the place), as the pages found would lead back to the first place; after a move the login's pages are found again from inside the named place by the fresh login (Scout maps it, `checks: false`, then `RoleSession.discover`, `foundInPlace`), the scan's login takes the new way in only once at least one of them is found there and no page of another place was opened on the way (either is no move, said so), and no journey, change check, form or bug recording uses a page of that login it did not find again there (addresses compared normalized), and a recorded flow that starts on one is replayed without saving (`outOfPlace`: an address's shape cannot tell a record of the first place, as `/clients?id=7` shows), nor is a change-API write planned for it before the move sent; a check skipped so is Proov's own, never a question; and an answer means exactly one offered place (`placeIn`: the one it writes exactly, else the only one it names, as "Acme - Staging" also names "Acme"; in other words, read by `whichPlace` against the chooser and then the same way), never a chooser line such as "Create organization". The notes say what the answer allows ("any test data they send goes there"), as they are written before the forms and journeys run. Logged-in discovery follows no link that names another of the account's places (`leadsTo`, the place-name half of the press rule `staysRefusal`, through `RoleSession.discover`'s `leadsAway` and the crawler's `skipLink`, 2026-12-05): a link is read as a press is (its label and `aria-labelledby`, its words apart and run together, picture alt text, tooltip and inner labels, `linkWords`), and only a place it names shuts it, as a link opens by its address, which the logged-in address rule judges. The places are read once per login from everything its choosers offered besides (`placesAmong`, 40 names at a time, all of them; the place question offers four and the places pass enters `MAX_OTHER_PLACES`), as a chooser also offers "Create organization" or "Settings", whose links must still be followed; when the AI's answer cannot be read, every name the chooser offered counts. The crawl lists such pages apart from links that would log out (`CrawlResult.namedAway`, with their own note): a page such a link names after it was opened is left out with every page found through it, and as opening it may have moved the session, that login sends no test data in the scan (`HeldWrites.why` `strayed`, which no answer lifts in that scan); a link back to the page it is on or to a start page is left alone, as its address changes nothing. A way in that chose no place is not taken again by the AI choosing one by itself (`walkIn`). a page such a link names after it was opened is left out of the crawl with every page found through it, and a link back to the page it is on or to a start page is left alone, as its address changes nothing. Every sign-in of one account, its fresh ones included, shares one clock (`RoleSession.clock`), so an account with an authenticator code waits for the next code. The questions after the first round are only what a stuck journey needs that was not asked (`<asked>`), and a journey is walked again only for an answer the first round did not have. Later questions are added after it (`askQuestions` appends under the row lock), and a scan run starts with none. The questions go in `scans.questions`; `POST /api/scans/:id/answers` writes answers under a row lock, refuses one holding a secret, puts a named organization on the login (`entry_choice`, audit `login.place`), and takes nothing once the scan has finished. The scan goes on, and before the places pass `waitForAnswers` polls for up to `ANSWER_WAIT_MS` (each poll touches the watchdog; a stop or the time limit ends it). Each answered journey is walked again with its answers as `<owner>` data (`ChangeCheck.owner`). An organization named only after that wait is read at this step: when it is the one the scan is in, its create journeys are planned with writes for that login and walked with writes on, after `writesBegan` is set. An answer that is not the name ("first org", a typo) is read by the small model against the lines of the chooser screen Scout saw (`ScoutResult.chooser`, `whichPlace`); only a line of that screen is taken, and it replaces the answer on the login, while an answer that names none of them is not kept (2026-12-02).

*Getting back in after a new login, built 2026-12-02 (`role-session.ts` `walkIn`, `scout.ts` `wayInAgain`):* a re-login replays Scout's recorded steps first. A chooser card can carry text that changes while a scan runs (a plan's renewal date), so its exact name may be gone: the AI then takes the way in again from the new login's session, in that login's own browser (the login browser of the scan's start is closed by then), told to choose the place chosen before, and its result counts only when that choice is confirmed by the page's words (`named`); its steps replace the recorded ones for the next login. A page whose session still ended gets no page checks on its kept HTML (`keptHtmlChecks`), as that copy is a sign-in screen or an empty shell.

*Proov's test email and phone in the step tester, 2026-12-02 (`change.ts` `TEST_WORDS`, `testValues`):* the AI gateway hides every email and phone number it is sent, Proov's own instructions included, so the tester is told the words `{test-email}` and `{test-phone}`; Proov types a fresh fictional address for each check and its fictional phone in their place, also in a proof. Before, the tester saw `[EMAIL]`, typed it, and every journey that filled an email field stopped.

*Forms behind a button, and forms that grow, 2026-12-02 (`pipeline/src/forms.ts` `discover`, `browser/src/forms.ts` `signatureOf`, `browser/src/in-page.ts` `pageShape`):* up to four "Add", "New" or "Create" buttons or links a page has are each opened on a fresh load to find a form in a dialog or a page of its own, and what was found before a page ran out of time is kept. A run of numbered fields ("Tag 1", "Tag 2") counts once in a form's signature, so "Add tag" growing a form neither makes it another form nor loses it on the next load. A press that adds an empty field counts as a change (the page's fields, not only its text): a "may add a row" look, never "the button does nothing". Forms left unsent because the organization was not named say so, instead of asking to tick "Submit forms with test data" when it is ticked.

### Triage and verification

Rules in [03 § Verification](03-rulebook.md#5-verification-nothing-reaches-the-customer-unproven). Architecture points:
- Reproduction runs are **code**: the minimal action list replays in a **fresh browser context** (new profile, cleared storage) — no LLM in the replay.
- The **independent verifier** is a separate call with a separate prompt, seeing only the evidence pack (steps, expected vs actual, screenshots/crops, DOM snippet with injection-like text stripped, network excerpt, oracle claim). It cannot see the explorer's reasoning. It must name the oracle and return `confirm | reject | needs-review`.
- A verifier `reject` on a candidate with a **deterministic oracle** (standard, Claims rule, API vs UI, History) never drops it — it goes to **Needs review**. Page text cannot talk us out of a real bug.
- Verifier calls are not interactive → **batch API** where latency allows; Monitor and compromise alerts use the live API.

### Dedup & history

- Fingerprint = hash(category, host + normalized URL pattern, element role+name path, oracle, normalized message).
- Compare with the previous scan: `new`, `existing`, `fixed`, `regressed`. Monitor alerts only on `new` and `regressed`.
- Customer statuses on a finding: `open`, `disputed` (customer says not a bug → re-verified, then goes to the review console), `accepted risk`, `won't fix`. Accepted risks are listed in the verdict, not hidden.
- **Finding owner:** `site` (customer can fix), `platform` (e.g. Salla/Shopify checkout itself — shown as "report to the platform", does not block the merchant's verdict), `third-party` (widgets, payment provider pages).

### Reporter

- **Two files per Quick Scan, Audit and Re-test:** an **owner report** (≈2-page PDF, Arabic first, business language, verdict + top 5 problems + business impact; white-label for agencies — the disclaimer cannot be removed) and a **developer report** (full interactive HTML + PDF). Monitor runs send alerts and update the live report.
- The **verdict is computed by code** from checklist results and findings ([03 § 14](03-rulebook.md#14-go-live-readiness-checklist)); no model decides it.
- Large inventories are shown **collapsed by template cluster** in the page tree.
- Developer outputs: interactive HTML, PDF, JSON (open schema `proov.report.v1`), JUnit XML (CI test reports), a Markdown issue per finding, **direct issues in GitHub / Jira / Linear** (one per problem, linked on the finding; `packages/trackers`), **CSV** (formula-safe cells), a **fix prompt** per finding and a bundle of all of them (for Cursor / Claude Code / Copilot), and an **evidence zip** whose `manifest.json` lists the SHA-256 of every file; Slack, Teams or email summary on monitors.
- Every finding also carries **"why this might not be a bug"** — one honest counter-argument per rule, in Arabic and English, fixed text so it cannot be invented.
- **"What we need from you"**: every coverage gap the customer can close (test account, staging with test payments, domain verification, a Deep scan, robots.txt allowance) is listed as a to-do.
- **Share links**: read-only report for people without an account; expire (1–90 days), revocable, view-counted; only an HMAC of the token is stored; security details are never included.
- **Developer integrations:** `proov ci` (exit codes 0 pass / 1 gate failed / 2 scan failed / 3 timed out; `--fail-on not-ready|S1…S4|never`; `--change` tests the pull request's own change) and an MCP server (`start_scan`, `test_change`, `wait_for_scan`, `get_scan`, `list_findings`, `get_fix_prompt`, `preview_plan`, `list_scans`, and monitors: `list_monitors`, `create_monitor`, `pause_monitor`, `run_monitor`, recorded flows: `list_flows`, `run_flow`, and a finding's evidence and issue: `get_evidence` — its screenshot as an MCP image —). Both talk to the API only.
- **Testing a change** (built 2026-11-03/04, Claude key; the feature-test mode of step 0 for one change): the ticket is read from the site's own tracker (title, description, first comments, Jira custom-field criteria), with the diff and the summary; the strong model plans checks and the pages they need (those pages get the full browser pass first); each check is worked out step by step on the live page by the small model from the accessibility outline, under the replay's write rules; the steps found are replayed fresh for the verdict (twice before "does not work"). "Not verified" is never a verdict on the change. Ways in: the dashboard, `proov ci --change`, MCP `test_change`, and the tracker's webhook when a ticket reaches the team's "ready to test" status or label (`ticket_triggers`; only the secret's hash is kept; only tickets of the connected repository, project or team; the result is posted on the ticket). Ticket keys are checked against their tracker's shape before any request (`packages/trackers/src/keys.ts`).
- **GraphQL and toggles** (built 2026-11-05): `packages/api-testing/src/active.ts` reads a GraphQL document as its own reader would, with comments gone and strings empty, to say whether it only reads and what it names; the API's list of what it has reaches the planner and the sweep. `packages/browser/src/exercise.ts` uses each named toggle outside a table row and any form a person sends (a submit button, a Save-named button, or Enter in its only text box, the HTML rule) and compares the page's text, markup and other controls' states. `packages/replay` proves an order of texts and that an action changed the page.
- **A change's reach** (built 2026-11-05): the plan runs after the logins, so it knows the pages behind them, and is told what else uses the changed code (`apps/cli/src/git-change.ts`, from git) and the routes those files declare. API checks (`packages/pipeline/src/api-checks.ts`) run in browser contexts, so a check has the test account's cookies, and its bearer token when the app sends one; a backend with no pages uses a saved token (`site_access.api_token`, sealed). When a change touches sign-in, `auth-checks.ts` runs a fixed set per account in contexts of its own. Change checks run before forms, whose test data would change what they read. Every model reply goes through `jsonFromModel`, which takes the last complete object; a pass and a failure each get a second look by a call that did not write the test.
- Every finding carries a one-line generic fix hint from templates; detailed platform-specific fix guides are a paid add-on module.
- Bilingual: Arabic and English side by side or toggled. Findings text is generated from structured fields with templates first; the LLM only writes the executive summary and plain-language explanation (batch, small model).
- Sections: summary score per dimension, verified bugs by severity, needs review, suggestions, coverage map, **not covered**, session sheets, budget used.

### Review console (internal)

A private screen for the founder (later: hired reviewers) between verification and release. Lives in a separate internal app (`apps/admin`), never in the customer app.

| Tier | What waits for review | If not reviewed in time |
|---|---|---|
| **Pilots** | Every finding | Report waits (pilots are few; founder commits to 24h) |
| **Self-serve** (after pilots) | Nothing blocks. Agent-found S1/S2 are reviewed when possible; a random **sample of S3/S4** is reviewed every week to keep measuring precision | Machine-verified findings (2/2 or 3/3 + verifier) release on time |
| **Managed** (Phase 5) | All S1/S2, with an SLA | — |
| **Compromise alerts** | Never wait — fast path, owner alerted immediately | — |

- Deterministic-oracle findings (axe violation, 404, missing header) never need human review.
- Per finding: video, screenshots, minimal steps, `curl`, oracle, verifier verdict, agent's reasoning summary.
- Actions: **Approve** · **Reject** (not a bug / agent mistake / duplicate / out of scope) · **Edit** (severity, wording, category).
- Customer disputes land here too.
- Every decision is stored as a label → feeds the real quality set ([04 § Quality measurement](04-roadmap.md#quality-measurement)) and shows which rules produce false positives.

### Failure handling

| Mechanism | Behaviour |
|---|---|
| **Pre-flight check** (free, ~2 min, before a paid scan) | Reachable? bot protection? CAPTCHA? credentials log in? domain verified? **site safe to visit**? Returns **per-area blockers**: if only some areas are blocked (e.g. CAPTCHA on login), the customer chooses: fix first, or run a partial scan of what is testable (priced accordingly). A `401` basic-auth challenge on staging = "auth wall, credentials needed", not a failure |
| **AI provider outage** | AI-free stages keep running; agent sessions release their browsers and resume from checkpoints (with re-login) when the provider is back; counted as **our fault** — new ETA to the customer, free rerun if the report is late beyond the promise. A fallback model is only enabled after passing the bug-zoo gate |
| **Checkpoints** | Results saved page by page; a crash or outage resumes from the last finished page, not from zero |
| **Site down mid-scan** | Detect (many 5xx / timeouts / maintenance page), pause, retry with backoff, resume; an outage window is reported once, never as dozens of bugs |
| **Partial report** | Always delivered: what was tested, what was blocked and why, how to unblock |
| **Our fault** (crash, our bug) | Free rerun, no charge |
| **Customer-side block** (credentials, IP allowlist, CAPTCHA) | Scan paused; customer fixes; resume free within 7 days |

### Hacked or malicious sites

Two sides — protect **us**, and warn the **customer**.

**Protect our workers:**
- Before scanning, check the target and every off-site link against threat lists (e.g. Google Safe Browsing, URLhaus — check terms and quotas before use).
  - **New submission** flagged as phishing/malware → **refuse the scan** and flag the account for review.
  - **A verified customer's site that turns unsafe** later (e.g. hacked between Monitor runs) → **urgent alert to the owner**, active testing paused, passive compromise checks continue. The victim is never treated as the abuser.
- Browsers run sandboxed in throwaway containers with no access to our network; downloads are **never executed**. Downloads from **verified domains** (invoices, PDFs, exports) are parsed in an **isolated no-network parser worker** with size/type limits; from unverified domains only type, size and hash are recorded.
- Navigation is limited to the project's allowed domains; unexpected redirects to other domains are blocked and recorded.
- Off-site links are checked by reputation, then **by HEAD request from the Gatekeeper only** (never by the agent) to report broken external links. `tel:`, `mailto:` and `wa.me` links are checked for correct format (country code, no leading zero), never followed.
- A worker that sees exploit-like behaviour (crash loops, unexpected processes, downloads without a click) is killed and the scan is quarantined.

**Warn the customer (compromise indicators → S1 "site may be hacked"):**
- Injected spam (pharma/casino/hidden link blocks, foreign-language keyword pages the customer doesn't publish).
- Unknown third-party scripts, especially cryptominers or obfuscated scripts not in the previous scan.
- Redirects to unrelated domains (often only for mobile or for visitors from search engines).
- Outbound links or iframes to domains on threat lists.
- Defacement or text the business would never publish.
- Payment-page skimming signs: extra scripts or form fields on checkout that weren't there before.
- **Cloaking check:** a small variation pass loads key pages with a search-engine referrer and a mobile user agent, because injected spam and redirects are often shown only to those visitors.

Compromise alerts take the fast path: verified by reproduction, then sent to the owner immediately — they don't wait for the review queue or the report.

### Record and replay

- Every successful explored path is compiled from the action log into a **Playwright flow file** that stores, per step: intent ("open cart"), locator chain (role+name first, then test-id, then text, then CSS), and assertions (post-conditions).
- Replay runs the file with no AI. On a step failure: (1) try the locator chain; (2) if still failing, the small model proposes a locator heal **for that step only**; (3) the heal is a **reviewable diff**, never silent; (4) assertions and money/auth steps are **never** healed — a failure there is a finding candidate.
- Customers can download flows as a Playwright project (Phase 3; push to their repo in Phase 4).
- **Built 2026-10-30 without AI (`packages/replay`):** the owner records a flow by clicking through the site in a server-side browser shown in the dashboard; steps keep the locator chain above; every scan replays every flow in a fresh context (visitor or a saved test account) under the scan's write rules; a step that fails twice is a finding. No heal step yet — a changed page means re-recording; the AI heal proposal comes with the key.
- When an area is restructured, its flows are **re-recorded** from the fresh test, and the old flow versions are archived.

## Page-by-page testing

The **page** is the unit of completeness: every page is listed, every page gets a status, nothing is skipped silently. Flows across pages run as a second pass on top.

### What counts as a "page"

A **page entry** = host + route pattern + state + role + locale. Examples: `/customers` (list), `/customers/:id` (detail), `/customers/:id?tab=invoices` (tab), "New customer" modal, checkout step 2, the same `/settings` seen as admin vs staff. Also non-HTML surfaces the user sees: transactional emails, generated PDFs, error pages (404/500), empty states.

### Building the inventory

| Source | Finds |
|---|---|
| Sitemap(s), robots.txt | Public URLs |
| Crawl: links, nav menus, footer, breadcrumbs, search results | Linked pages |
| SPA route capture (History API, router link handlers) + route manifests found in the app's JS bundles *(hypothesis: works for common frameworks; verify per framework)* | App routes never linked in HTML |
| Element expansion: clicking buttons that open modals, drawers, tabs, accordions, wizard steps | In-page states |
| Per-role crawl after login | Pages only some roles see |
| Flows (emails, PDFs, confirmation pages) | Non-page surfaces |
| Customer additions | Hidden or hard-to-reach pages; the customer **confirms the list** ("did we miss anything?") — by template cluster + critical pages on large sites, not page by page |
| Previous scans | Pages that existed before (→ removed? moved?) |

Each entry stores: how it was found, template cluster, parent page, role(s), locale(s), depth, and whether it is reachable without login.

### The page pass

Pages are tested **one by one** (parallel across workers, but each page has its own result card):

1. **Load**: once (phone width, own locale) for light pages; at each viewport × locale (× role for app pages) for full pages — status, redirects, console/network, timing.
2. **Detectors** (L0): light subset on every page; full set (a11y, SEO, design, RTL, responsive, content, go-live items) on full pages; passive API checks on calls the page makes.
3. **Element inventory:** list every interactive element (role, name, location): links, buttons, inputs, selects, tabs, menus, toggles, uploads.
4. **Element-by-element:** each element is exercised once (safe actions only on prod): links resolve, buttons do something (Purpose oracle — no dead clicks), menus open/close, tabs switch, forms get input-design tests (verified domains). Elements that open new states add new page entries.
5. **Page result card:** status (pass / issues / blocked), findings, element coverage (`tested / total`, with a reason for every untested element: safety-blocked, needs credentials, destructive, out of budget, excluded by customer).

**Depth by template** (cost): every page gets steps 1–2 (light). Full detectors and steps 3–4 run on **2–3 representatives per template** and on critical pages; other pages in the cluster are marked "covered by template X (representative: …)" and are promoted to full if their structure differs notably.

### The flow pass

After pages, flow charters (Money tour, CRUD round trips, auth, business-rule checks) cross pages that are **already tested**, so flow failures are not confused with page defects. Flow results link to the pages they touched.

### Coverage and the report

- **Page coverage** = pages tested (deep or via template) ÷ pages in the confirmed inventory.
- **Element coverage** = elements exercised ÷ elements found on deep-tested pages.
- The report's main view is a **page tree** (site structure) with a status per page: 🟢 pass · 🟡 issues S3–S4 · 🔴 S1–S2 · ⚪ not tested (reason). Click a page → its findings, element coverage, screenshots per viewport/locale.
- Re-test works per page: changed pages retest; restructured pages retest from scratch.

## The agent loop

```
 observe ─▶ decide ─▶ guard ─▶ act ─▶ check ─▶ log ─┐
    ▲                                               │
    └──────────── budget left & mission open ◀──────┘
```

| Step | What happens | Notes |
|---|---|---|
| Observe | Compact page state: accessibility tree (role, name, state) of visible interactive elements, URL, title, open dialogs, recent console/network events. Screenshot **only** when the decision needs vision (visual/RTL judgement), cropped and downscaled. | Text snapshot is far cheaper than screenshots. |
| Decide | Model returns one action from a fixed vocabulary + **expected post-condition** (URL pattern, element appears/disappears, field value, network call + status). | Structured output only. |
| Guard | Safety layer checks the action (see [Safety layer](#safety-layer)). Blocked → logged, not executed. | Code, not prompt. |
| Act | Playwright executes. Credentials are injected by the executor from placeholders (`{{cred:admin.password}}`); the model never sees secret values. | |
| Check | Code evaluates the post-condition. Mismatch → triage. Detectors run on new states. | The model proposes, code judges. |
| Log | Action, before/after state hash, timings, network, console → session log (becomes evidence and flow file). | |

Action vocabulary: `navigate, click, fill, select, check, press, hover, drag, upload(sample), download, scroll, wait_for, go_back, reload, switch_locale, set_viewport, login(role), open_inbox, read_otp, assert`. No arbitrary JavaScript.

Stop conditions: mission complete, budget exhausted, no new states for N steps (diminishing returns), blocked by safety, blocked by bot protection (→ "unverifiable", not a bug).

## Cost control: the AI ladder

| Level | What | AI cost | Used for |
|---|---|---|---|
| L0 | Deterministic detectors | none | All profiles, all pages up to cap |
| L1 | Deterministic input engine + crawler + replay | none | Forms, flows, monitor |
| L2 | Small fast model (e.g. Claude Haiku class) on **text** snapshots | low | Charter planning, exploration steps, triage, locator heals, summaries |
| L3 | Strong model (e.g. Claude Sonnet class), vision when needed | higher | Complex app flows on escalation, ambiguous visual/RTL judgement, verifier on S1/S2 |

Cost levers, all implemented in the AI gateway or the scheduler:
1. **Deterministic first** — L0/L1 always run before any model call; models see summaries, not raw HTML.
2. **Template dedup** — test representatives, not every page.
3. **Text before vision** — accessibility tree by default; screenshots only on demand, cropped.
4. **Escalate, don't default** — L2 decides; L3 only when L2 reports low confidence or the charter is marked complex.
5. **Prompt caching** — rulebook + system prompt + site context are a stable cached prefix.
6. **Response cache** — key = (prompt version, model, state hash, question); identical states across sessions reuse answers.
7. **Batch API** — verifier, report summaries, translations (not latency-sensitive).
8. **Compiled replay** — repeat scans replay flows with zero AI; AI wakes only on failure or change.
9. **Skip unchanged** — content hash per page; unchanged pages skip deep re-testing on Monitor runs.
10. **Hard budget ledger** — per scan and per plan; when exhausted the scan finishes with what it has and the report says so.

**AI-off mode** (per project, contract option): only L0, L1 and replay run; nothing is sent to any model. For buyers who forbid foreign AI processing (government, banks) until in-region inference exists (Phase 5). The report states which checks were not possible without AI.

Before choosing models and prices in code, check current model IDs, pricing, caching and batch details against the Claude API reference — do not hard-code from memory.

Targets (hypotheses, to measure in Phase 1–2): P1 AI cost per scan ≈ cents; P4 audit cost a small fraction of the audit price.

## Auth kit

| Capability | Phase | Design |
|---|---|---|
| Username/password | ✅ built | Vault entry per role (`site_logins`, sealed secret); the login executor (`packages/auth-kit/src/login.ts`) finds the visible password field, its username/email field and the form's own submit button — one page, two steps (email → Next → password), a form behind a "Log in" button, or a script-only form. Success = left the login page or the form disappeared, **and** the session changed (cookie or stored token). CAPTCHA and two-step codes are named, never attempted. A newsletter box is never used as a login form |
| **Multiple roles** | ✅ built (inventory) | One vault entry per role; per-role logged-in crawl in a real browser (`packages/pipeline/src/role-session.ts`) adds the pages a visitor cannot reach, tagged with the role in pages, results, findings ("Log in as … " is step 1) and reports. (Cross-role *authorization* attacks: Phase 4, authorized only) |
| Email OTP / magic links / verification emails | ✅ built (sign-in); hosted inbox pending | Each test login gets its own **Proov inbox address**, `qa-<site>-<role>@inbox.proovqa.com` (`packages/core/src/inbox.ts`); the customer registers the test account with it (or forwards the site's sign-in emails to it). With *email sign-in* on, the login executor reads the code or link the site sends after the password — or instead of one ("email me a sign-in link", saved with no password) — from the inbox (`packages/auth-kit/src/inbox.ts`): a code is 4–8 digits near words like "code" (never a year, decimal, date or phone number); a link must be on the site or a subdomain and look like a sign-in link (never unsubscribe, images, other sites). Email is untrusted data: a code is only typed into the site's code field, a link only opened on the site; the token never appears in results; a used email is deleted. Locally the inbox is Mailpit; hosted, an inbound-mail service on `inbox.proovqa.com` (MX record) feeds the same `Inbox` interface. If the email never comes, the result names the address and asks whether the site sends email |
| TOTP (authenticator apps) | ✅ built | Customer gives the test account's setup key (or the `otpauth://` link behind the QR code), sealed in the vault like the password. After the password the executor recognises the code step (one field, or one box per digit; a generic `code` field only when the page talks about a verification / authenticator code, so a gift-card box is never mistaken for it), types the RFC 6238 code (`packages/auth-kit/src/totp.ts`, SHA-1/256/512, 6–8 digits), waits for a fresh code when the current one has under 5 s left, and retries once with the next code before reporting the key as wrong |
| Session reuse | ✅ built | Log in once per role, save storage state (cookies + local storage), start every page's fresh browser context from it; a page that lands on the login form = session ended → one shared re-login (max 3 per role per scan) and retry |
| Logged-in safety | ✅ built | Logged-in contexts block requests to log-out URLs and page loads of plain links that cancel / delete / remove / unsubscribe / revoke (`packages/safety/src/session-guard.ts`); the crawler never queues them; the action guard never clicks "Log out"; the production write guard still blocks every change |
| Staging basic auth / preview protection | ✅ built | Sites → Access → *Staging password*: sealed, sent as an `Authorization: Basic` header to the site's own host and subdomains only (`packages/pipeline/src/site-access.ts`) — on the safety check, crawl, site checks, re-checks, every browser page and every login |
| Bot protection | ✅ built (header) | A **per-project secret bypass header** (`x-proov-bypass`, 32 random characters, sealed) the customer adds to a WAF skip rule — the dashboard shows the exact Cloudflare expression — instead of IP allowlists, which would let every user of our platform past that site's protection. Sent only to the site's own host and subdomains (the browser adds it per request after an on-site check; third-party scripts, CDNs and analytics never get it). A blocked scan says whether the header is missing or the rule does not match. Published egress IPs stay the fallback when hosted |
| Phone OTP (shopper / user login) | **Verify before Phase 2** | *Hypothesis: some Gulf store platforms (e.g. Salla) require shopper login by phone OTP before checkout.* If confirmed, leased Gulf numbers (or a merchant-side test customer bypass) move into Phase 2; otherwise Phase 4 |
| SSO (Google/Microsoft/Okta) | ✅ built (session import) | The identity provider's login is never automated. The owner signs in to the test account in their own browser and pastes the session (Cookie-Editor JSON, a `Cookie` header, or a Playwright storage state) with a page only that account can open; only the site's own cookies are kept, sealed (`packages/auth-kit/src/session-import.ts`). Proov checks the page opens as itself (no redirect to a sign-in page, no login form), uses the session as it is, and — since it cannot renew it — reports "paste a fresh session" when it ends. A non-SSO test login per role stays the better option where the site has one |
| CAPTCHA (incl. Turnstile) | — | Never solved. Customer gives a test key / bypass on test env; on production, login behind CAPTCHA is "not testable" (other areas still tested) |

## Payments

- **Payment profile per provider**: test cards / test phones / OTP rules, expected redirect domains, success/failure markers.
- MVP: one Gulf aggregator with public sandbox data (candidates: Moyasar for mada + STC Pay; Tamara; Tabby OTP flow; HyperPay). Founder picks the first.
- English/US pack: **Stripe test mode** profile at launch (widely used, public test cards), PayPal sandbox and others later. Production checks (methods shown, totals, sales tax line, currency) need no sandbox.
- Agent follows hosted-checkout redirects off the merchant domain only to the provider domains in the profile.
- **Production:** stop at the payment step; verify the step loads, methods shown, totals correct (VAT, coupons, shipping, currency, decimal rules). Never submit.
- **Test environment + sandbox profile:** run the provider's test cases — success, declined, insufficient funds, 3DS challenge, and **cancel on the gateway page then return** — and verify the site handles each correctly (success page, order confirmation, confirmation email; no broken or duplicate order on cancel/decline).
- No sandbox (e.g. PayTabs per its docs) → "not testable without demo account", never a false failure.
- **Expected payment methods depend on the visitor's country and browser** (e.g. Apple Pay only in Safari; some methods only for KSA visitors). Expectations are set per egress country + browser; a method that can't appear from our region/browser is "unverifiable from our region", never "missing".
- Phase 4: 3DS challenge handling; KSA egress for mada/Apple Pay rules; more providers.

## API testing

API checks are mostly code: a request returns the right thing or it does not. That makes them cheap and high-precision. Rules in [03 § API rules](03-rulebook.md#12-api-rules).

| Source | What it gives | Availability |
|---|---|---|
| **A. Observed traffic** | Every XHR/fetch/GraphQL call captured (HAR) while crawling and exploring → endpoint inventory with method, path pattern, params, response shape (of successful answers only, so a rate limit's error body is never a field a later scan misses), timings, triggering UI action | Every scan, no setup, prod-safe (observe only) |
| **B. Active tests** | Replays and variations of observed requests through Playwright's request API, with the session of the logged-in test role | Verified domain + test environment (mutations); on production only read-only replays of the **same** request (no changed IDs, no new parameters) |
| **C. Customer specs** | OpenAPI/Swagger, Postman collection, GraphQL schema → endpoints the UI never calls | Phase 4 |

Checks by source:
- **A (passive):** first-party 4xx/5xx tied to the triggering action; slow endpoints (p50/p95 per endpoint); **API vs UI consistency** (value in response ≠ value on screen); **excess data exposure** (fields in responses the UI never shows — other users' emails/phones, internal IDs, hashes, tokens); **contract drift** vs last scan (field removed, type changed); CORS (wildcard with credentials), cache headers on personal data, stack traces in errors, GraphQL introspection open on prod.
- **B (active):** **server-side validation** — resend a form's request with values the UI blocks (over `maxlength`, negative quantity, disallowed enum); invalid input → expect 4xx, a **5xx is a bug**; missing required fields; wrong types; **double submit** (same request twice must not create two records/orders); pagination and empty results.
- **Phase 4, authorized only:** multi-role authorization — role A requests role B's resource IDs (customer-supplied test accounts, test environment, written consent) → must be refused. Maps to OWASP API Security Top 10 (2023) object-level authorization.

Evidence for API findings: method, URL, redacted headers/body, status, response excerpt, timing, the UI action that triggered it, and a ready-to-run `curl` command. Verification: replay the request in a fresh session (code, no AI) — 2/2 like any finding.

Export: observed endpoints as an OpenAPI draft and as Playwright API tests the customer can keep.

## Re-test and change detection

Goal: "we tell you when it is really fixed" — and catch what the fix broke.

**Triggers:** customer clicks Re-test (all or selected findings), schedule (Monitor), deploy webhook, or CI.

| Step | What | AI? |
|---|---|---|
| 1. Replay open findings | Run each open finding's minimal repro steps in a fresh context | No |
| 2. Classify each | `fixed` (post-condition now passes, 2/2) · `still open` · `area restructured` (steps can no longer run: element/route gone, template changed) | No |
| 3. Detect changes | Compare with the last scan: new / removed pages (inventory), changed pages (content hash), changed templates (DOM skeleton fingerprint distance), changed API contracts | No |
| 4. Restructured areas → **fresh test from scratch** | Full detectors + charters for that page/flow as if new; old findings there are closed as "area changed — retested" and replaced by the new results | Yes (budgeted) |
| 5. Regression sweep | Replay all recorded flows; L0 detectors on changed pages; light checks on unchanged pages | Only on failure |
| 6. Fix report | Fixed ✅ · still open ❌ · new issues · regressions caused by the change · restructured areas retested · updated go-live verdict | Summary only |

If most of the site changed (e.g. redesign: > ~50% of templates changed — threshold to tune), run a **full fresh scan** instead.

Matching never relies on the fingerprint alone: a finding counts as fixed only when its own repro steps run and the expected result now holds.

Re-test also:
- asks for permission on **new forms** found in changed areas (untested until allowed, and shown as such);
- asks the customer to **re-confirm business rules** whose source pages changed;
- **re-records flows** for restructured areas.

**Allowance** *(hypothesis, set in pilots)*: an Audit includes 2 re-tests within 30 days; re-testing restructured areas beyond the allowance uses paid credits. Credentials are kept until the re-test window ends, then auto-deleted (see [07 § 6](07-legal-and-resilience.md#6-keep-less-data)).

## Experience library (learning loop)

Every site we test makes the next scan smarter. Confirmed bugs become reusable **patterns**; patterns run as an extra round on new sites; the best ones graduate into permanent checks.

```
 approved finding ─▶ abstract into pattern ─▶ library ─▶ match to new site ─▶ experience round
        ▲                                                                          │
        └──────── stats: hits, false alarms, misses ◀──────────────────────────────┘
                         │
                         ├─ high hit rate, seen on ≥ N sites ─▶ promote to rulebook / detector / platform pack
                         └─ low hit rate or false alarms     ─▶ retire
```

**1. Collect** — sources:
- Findings **approved** in the review console or confirmed by the customer (never raw agent output, never page text — so a hacked site can't teach us wrong lessons).
- **Missed set**: bugs the customer knew about that we missed → pattern describing how to find them.
- **Rejected findings** → **negative patterns** ("looks like a bug but isn't on this platform/page type") that lower false alarms.

**2. Abstract** — a pattern stores only generic facts, **never customer data** (no URLs, names, content, credentials):

*Built so far (2026-10-30): the counting part — `issue_patterns` holds per rule only its category, severity, sites seen, times found and people's confirmations and rejections, shared by every organization; the Learning page lists the rules found on the caller's own sites, named by their own findings (a finding's title can carry page text, so it never goes into the shared table).*

*Built 2026-10-31: the AI-free **negative patterns** — `rule_context_stats` counts the same judgements per rule and per kind of site (`platform:<name>`, `profile:P1–P4`, from the scan's profile); a rule marked "Not a bug" at least 5 times on one kind of site, and at least 3 times as often as it was confirmed there, is published on that kind of site under "Needs review" with the counts as its "why this might not be a bug" (`packages/pipeline/src/lessons.ts`, `findings.review_reason`). The first **missed set** is the public bug-tracker study ([public issues](research/public-issues/README.md)); a customer's own misses come from *Missed a bug?* on a finished scan (`missed_reports`, the organization's own rows, listed under Learning; abstracted into patterns once the AI step exists, with the founder's approval).*

*At scale (built 2026-10-31, `packages/experience`, AI-free part): a million reports are never read one by one. (1) Plainly-not-a-bug reports (labels, titles, empty) and duplicates — exact after normalising, near through a 64-bit SimHash of word 3-grams compared in four 16-bit bands, one pass — are set aside before any model reads them. (2) A small model labels the rest in batches (needs the key). (3) Labels are counted per group, never kept per report, and groups are ranked by what a new check would win: missed or partly caught, and detectable from outside. (4) Each batch of labels is used only after a person checks a fixed random sample of 200 and the share right is at least 85% at the lower end of the 95% Wilson interval. (5) A check built from a group must catch its planted bug in a bug zoo before it ships (bugzoo/p4-app). Run on the 1,980 public reports: 66 set aside as not bugs, 3 duplicates.*

| Field | Example |
|---|---|
| Category + oracle | permissions · Product oracle |
| Context (when it applies) | profile P4 · has ≥ 2 roles · page type "record detail" · platform any |
| Trigger (how to find it) | open another role's record by changing the ID in the URL; expect 403 |
| Check type | deterministic check / input set / charter template |
| Severity guide | S1 |
| Safety class | test env + authorised only |
| Stats | sites matched, hits, false alarms, last hit, version |

Abstraction is done by the small model from the structured finding, then **approved by the founder** in the review console (one click) before it enters the library.

**3. Match** — after the profile, brief and inventory, match patterns by context (platform, profile, page types, features, locales, roles). Rank by `hit rate × severity`, within the experience round's own budget slice.

**4. Run (step 7b)** — after the normal page and flow passes, run matched patterns as targeted checks or short charters. Same safety layer, same verification gate, same review rules — patterns never bypass anything.

**5. Learn** — every run updates the stats:
- **Promote:** hit rate high and seen on ≥ N different sites (N to tune, e.g. 5) → becomes a permanent rulebook item / detector / platform-pack check, with a mutator that proves it fires (see [04 § Quality measurement](04-roadmap.md#quality-measurement)). Deterministic = cheaper and faster than the experience round.
- **Retire:** low hit rate over many matches, or repeated false alarms → disabled, kept for history.
- **Platform patterns:** a bug seen on many Salla stores that comes from Salla itself → owner `platform`, and a candidate for a report to the platform.

**Privacy:** patterns are aggregated, anonymous know-how about *types* of bugs; no customer can be identified from them, and no pattern carries another customer's data. Stated in the terms and DPA ([07](07-legal-and-resilience.md)).

## Safety layer

Code, not prompts. Applied to every action and every network request.

| Guard | Production default | Test env default |
|---|---|---|
| Form submission on unverified domain | blocked | n/a (must verify) |
| Payment / order submission | blocked | allowed with sandbox profile |
| Destructive verbs (delete, remove, cancel subscription, close account, حذف, إلغاء) | blocked | allowed only on records our agent created |
| Outbound messages (invite user, send email/SMS to an address) | blocked unless address is our test inbox | same |
| Network requests | **Default-deny:** every first-party non-GET request (and GraphQL *mutation*, classified by operation type, not HTTP method) is blocked unless it belongs to a ticked permission or a known-safe pattern from the platform pack (search, add to cart, analytics). Blocked elements are marked "not tested — would write data" | Allowed, within mutation caps; customer denylist still applies |
| Rate | ≤ N requests/sec per site, backoff on 429/503 | configurable |
| Data entry | Only synthetic, clearly-marked test data (`qa-test+<scan>@ourdomain`) | same |
| Customer denylist | Paths, buttons, text patterns the customer forbids | same |

Every blocked action is logged; the report lists "areas not tested because of safety rules".

### Production permissions (customer checkboxes)

Most small businesses have no staging site. On production everything risky is off by default; the customer can switch on specific actions in the environment settings:

| ☐ Allowed on production | What we do | Default |
|---|---|---|
| Browse, search, filter, open menus/modals | Read-only actions | ✅ on (cannot be turned off) |
| Add to cart, view cart, open checkout | Cart only; we stop before any checkout form is submitted | ✅ on |
| Fill checkout contact/address steps | Synthetic name and address, our test inbox; phone only with a **number we own** (otherwise we stop before the phone field). May create an abandoned-cart record | ☐ off |
| Submit contact / lead / quote forms | Message marked `[QA TEST — please ignore]`, reply-to our test inbox | ☐ off |
| Subscribe to newsletter | Our test inbox address | ☐ off |
| Create test accounts (signup) | `qa-test+<scan>@<scanner domain>` | ☐ off |
| Book appointments / reservations | Marked test, furthest future slot | ☐ off |
| Place a cash-on-delivery order, then cancel it | Only if the site has a cancel action; marked test. **Warning shown:** orders may trigger shipping, ERP or SMS integrations — confirm none auto-dispatch | ☐ off |
| Real card or wallet payment | **Not offered** — use a test environment + sandbox | — |

**Submission caps** (shown on the consent screen): on production, each allowed form or action gets **one** real valid submission per scan (re-tests and Monitor runs included in that count per run). Invalid-input tests on production stay **client-side** — we stop before anything invalid reaches the server; server-side validation is tested only on test environments. Test environments also have caps (configurable) so a mislabelled environment can't be flooded.

**Built today — form testing (scan step 4c, `packages/pipeline/src/forms.ts`).** One checkbox, *Submit forms with test data*, stands in for the per-form choices below until the consent screen exists (founder, 2026-10-29: a site may have a test account on its live version, so the owner decides, in any environment). Without it, every case runs in the page, and from the first key typed every write the page makes — to the site, a form service on another host, analytics — and every request carrying the entry are stopped in the browser. With it (verified owner only), per form and scan: the correct entries (only the required fields; Arabic, emoji and quotes; the complete entry — at most three) and **at most two wrong entries** the page itself let out are sent; the report counts the test records created. Login, payment, sign-up / password and CAPTCHA forms and delete / cancel / log-out buttons are never submitted. Not built yet: the per-form choice, the consent record and the created-records ledger.

- After the page inventory, the same choice is offered **per form** ("allow this form?"), so the customer decides form by form; new forms found later are untested until allowed.
- We never invent phone numbers: a made-up valid Gulf number belongs to a real person. Form tests use only numbers reserved for fiction (202-555-01xx), whole — never cut or padded to fit a field; a required phone field that takes none of them gets only the empty-form case.
- Choices are stored in the **consent record** (who, when, IP, terms version), and the report shows "actions you allowed".

### Test data cleanup (customer checkbox)

Every record our agent creates is written to a **created-records ledger** (type, page, identifier, marker, time, the request that created it). Bulk imports use files generated from the customer's template with marked rows, and imported rows are reconciled into the ledger after import. The ledger and the request log of every write we made are kept **for the life of the consent record** — so "your agent created 40 orders" can always be checked against facts.

| ☐ After the scan | Behaviour |
|---|---|
| Delete the test data we created | Agent deletes via the UI **only** records in the ledger that carry our marker — never anything else. Items we cannot delete (e.g. messages already in the customer's inbox, orders in a platform without delete) are listed. |
| Keep it (default) | Useful for re-tests; the report includes the full list of what we created, with markers, so the customer can remove it any time. |

The cleanup result (deleted / could not delete + why) is part of the report.

**Built 2026-10-30 (`packages/pipeline/src/cleanup.ts`):** the ledger lives on each form report (case, request, the record's own address when the answer gave one — Location header or posted collection + returned id — and the values that mark it as Proov's). *Delete test records* on the Forms tab deletes through that address, not the UI, under the rules in [03 § 10](03-rulebook.md#10-safety-and-ethics); deleting through the UI needs the AI flow agent.

## Data model

Core tables (Postgres):

| Entity | Key fields |
|---|---|
| `organization` | plan, region, billing, concurrency limit |
| `user` / `membership` | user, org, role (owner/admin/member/viewer), 2FA methods |
| `client` | agency org, client name, white-label settings (agency clients) |
| `project` | org, client (optional), name, base URLs, allowed hosts, region pin, locale config, AI-off flag |
| `domain_verification` | project, host, method, token, verified at, last re-check, result |
| `gatekeeper_check` | URL, verdict (safe/unsafe/blocked), reason, facts, time |
| `consent_record` | immutable: scan/project, verifications, permissions, environment attestation, terms version, who, when, IP |
| `environment` | project, type (prod/test), base URL, headers, bypass header, safe-mode config, denylist, mutation caps |
| `credential` | environment, role, vault ref (encrypted), TOTP seed ref |
| `scan` | project, env, type (quick/audit/feature/monitor/ci), profiles, budget, status, cost, **build/commit id tested** (recorded per run so a report is tied to exactly what was tested) |
| `feature` / `acceptance_criterion` | project, name, source (text/Jira/Linear/GitHub), scope (pages/flows/APIs), criteria list, per-run pass/fail |
| `site_brief` / `business_rule` | project, summary, user types, ranked flows, rules (statement, value, source page), confirmed by/at |
| `page` / `page_cluster` | route pattern, state, role, locale, found-by, parent, template fingerprint, representative flag, content hash, confirmed by customer |
| `page_element` | page, role, accessible name, selector chain, type, tested (yes/no), untested reason |
| `page_result` | scan, page, depth (deep / light / via template), status, element coverage, findings count by severity |
| `api_endpoint` | project, method, path pattern, inferred response schema, p50/p95, triggering actions, last seen |
| `retest` | scan, trigger, per-finding result (fixed / still open / area restructured), changed areas, verdict before/after |
| `charter` / `session` | mission, SFDIPOT element, budget, session sheet, coverage |
| `action` | session, step, action, expected post-condition, check result, state hashes |
| `candidate` | source (detector/agent), triage result |
| `finding` | fingerprint, category, severity, priority, confidence, oracle, owner (site/platform/third-party), history status (new/existing/fixed/regressed), customer status (open/disputed/accepted risk/won't fix), verification record |
| `review_decision` | finding, reviewer, decision, reason, time |
| `issue_pattern` | category, oracle, context, trigger, check type, severity guide, safety class, positive/negative, status (candidate/active/promoted/retired), version, approved by |
| `pattern_run` | pattern, scan, matched, hit, false alarm (no customer data beyond the scan link inside the owning tenant) |
| `retest_allowance` | audit, included re-tests, used, window end, credits |
| `api_key` / `webhook` | project, hashed key, scopes, last used / signing secret |
| `evidence` | finding, type (video, trace, HAR, screenshot, DOM), object-store key |
| `flow` | project, intent steps, locator chains, assertions, version |
| `heal_proposal` | flow step, old/new locator, status (pending/approved/rejected) |
| `env_permission` | environment, action type or form, allowed, set by, set at |
| `created_record` | scan, environment, type, page, identifier, marker, cleanup status |
| `budget_ledger` | scan, model, tokens in/out, cached tokens, browser minutes, cost |
| `monitor` | project, target, interval (hours), scan options, alert email, Slack webhook, Teams webhook, only-on-changes flag, enabled, next run, last scan, last alerted scan |
| `share_link` | scan, **token hash** (HMAC; the token itself is never stored), report mode + language, expires at, revoked at, views |
| `job` | type, payload, status, attempts, run after, locked at (heartbeat), last error — the Postgres queue |
| `audit_log` | actor (user/agent), action, target, timestamp |

## Tech stack

**(decision)** TypeScript everywhere — Playwright, axe-core and Lighthouse are all native to Node.

| Layer | Choice | Why |
|---|---|---|
| Monorepo | pnpm workspaces | One language, shared types |
| Browser automation | Playwright | Industry standard; traces, video, HAR built in; export target for customers |
| Detectors | axe-core, Lighthouse, own modules | Mature, free |
| API | Node (Fastify or NestJS) | Simple, typed |
| Web app | Next.js or Vite + React | Founder already knows React |
| DB | PostgreSQL | One database for metadata **and** the job queue |
| Queue | Postgres-backed, own (`jobs` table, `FOR UPDATE SKIP LOCKED`, heartbeat + stale reclaim) — built 2026-10-28 instead of pg-boss: ~60 lines, no extra dependency | No Redis to run |
| Object storage | S3-compatible in chosen region (DigitalOcean Spaces in production; SeaweedFS in local Docker) | Videos, traces, screenshots |
| Outbound alerts | SMTP via nodemailer (Mailpit locally) + Slack incoming webhooks + Microsoft Teams Workflows webhooks (Adaptive Card 1.2; hosts `*.api.powerplatform.com` / `*.logic.azure.com` only) | Change-only monitoring alerts |
| AI | Claude API via one internal gateway module | Caching, routing, redaction, ledger in one place |
| Email inbox | Own catch-all domain (mail server or inbound-email API) | OTP / magic links / confirmation emails |
| PDF | Headless Chromium print of the HTML report | One template, two outputs |
| Auth for our app | Own, small (decided 2026-10-30, 04 § Decision log): scrypt passwords (Node `crypto`, OWASP settings), sessions in an HttpOnly cookie stored as a hash, one-time email links, hashed API keys — `apps/api/src/auth.ts` | No service or dependency to run or pay for; every route's sign-in is tested (`apps/api/src/app.test.ts`); passkeys and two-step sign-in come later (06 § C10) |
| Billing | Stripe / regional PSP | Decide with company country |
| Design tokens | One JSON source → CSS variables + Tailwind theme | See [05 design system](05-design-system.md) |
| Boundaries | dependency-cruiser (or eslint-plugin-boundaries) in CI | Package rules enforced, not just documented |

## Code structure

**(decision)** pnpm monorepo. Each package has one job; allowed dependencies are enforced in CI.

```
ai-qa/
├─ apps/
│  ├─ web/            Dashboard + report viewer (React)
│  ├─ api/            HTTP API: auth, projects, scans, findings, billing, webhooks
│  ├─ gatekeeper/     Isolated first-contact service: URL validation, reputation, one sandboxed load → verdict
│  ├─ admin/          Internal only: review console, kill switches, abuse review (separate from the customer app)
│  ├─ parser/         Isolated no-network worker: parses uploads and downloads (PDF, CSV, XLSX, OpenAPI)
│  ├─ worker/         Job runner (queue worker + monitor scheduler) and one-off `scan` command
│  ├─ cli/            `proov ci` / `proov preview` — CI gate with exit codes and JUnit; talks to the API only
│  └─ mcp/            MCP server (stdio) so coding agents can start scans and pull fix prompts
├─ packages/
│  ├─ core/           Domain types, finding schema + validator, oracle/severity enums  (no deps)
│  ├─ config/         The one env reader (zod-validated); refuses unsafe settings in production
│  ├─ db/             Postgres schema, migrations, repositories, job queue
│  ├─ storage/        Object storage (S3 / local folder) with traversal-safe keys
│  ├─ gatekeeper/     First-contact checks used by the pipeline until apps/gatekeeper is isolated
│  ├─ verify/         Domain-ownership rules (token, methods, scope, HTTPS gate)
│  ├─ pipeline/       The scan: gatekeeper → crawl → profile → site checks → page pass → group → verdict → store; plan preview, exports, monitors, share links
│  ├─ notify/         Email (SMTP) + Slack and Teams webhook senders
│  ├─ trackers/       GitHub Issues, Jira, Linear clients (send verified findings, reopen closed ones found again; no stored state)
│  ├─ client/         Zero-dependency API client shared by apps/cli and apps/mcp (presets, CI gate)
│  ├─ browser/        Playwright session factory, capture (video/trace/HAR), action executor
│  ├─ safety/         Action guard, network guard (default-deny writes on prod), denylist, caps, rate limiter
│  ├─ auth-kit/       Vault access, test inboxes, TOTP, session reuse, bypass headers
│  ├─ payments/       Payment provider profiles, region/browser expectations
│  ├─ profiler/       Site profiling + platform fingerprints
│  ├─ brief/          Site brief extraction + business rules
│  ├─ crawler/        Discovery, template clustering, state abstraction
│  ├─ detectors/      L0 detectors (a11y, links, perf, security, SEO, responsive, design, UI states, go-live)
│  ├─ packs/          Regional packs: arabic-rtl-mena/, english-us/, … (formats, payments, tax, legal links, platform packs, locale rules)
│  ├─ api-testing/    Endpoint inventory, passive + active API checks, OpenAPI export  (built: inventory + passive checks)
│  ├─ inputs/         ISTQB input engine
│  ├─ agent/          Charter planner, explorer loop, triage
│  ├─ verifier/       Reproduction, independent verifier, dedup, history diff, re-test
│  ├─ experience/     Pattern abstraction, library, matching, stats, promote/retire
│  ├─ replay/         Flow compiler, replayer, heal proposals
│  ├─ ai-gateway/     Model routing, prompt registry + versions, caching, batch, redaction, budget ledger
│  ├─ report/         Report model, AR/EN templates, HTML/PDF/JSON/CSV, exporters
│  ├─ tokens/         Design tokens source + build
│  └─ ui/             Shared React components built only on tokens
├─ bugzoo/            Seeded benchmark sites (one per profile) + expected findings
├─ prompts/           Versioned prompts and rulebook excerpts (data, not code)
└─ docs/
```

Dependency rules (enforced):

| Package | May import | Must not import |
|---|---|---|
| `core` | nothing | everything |
| `detectors`, `crawler`, `profiler`, `inputs` | `core`, `browser` | `ai-gateway` (they must stay AI-free) |
| `agent`, `brief`, `verifier`, `replay` | `core`, `browser`, `safety`, `ai-gateway`, `inputs`, `auth-kit`, `payments` | `apps/*`, `db` directly (results go through interfaces) |
| `api-testing` | `core`, `browser`, `safety` | `ai-gateway` |
| `report` | `core`, `tokens`, `ai-gateway` (summaries only) | `browser`, `safety` |
| `browser`, `auth-kit` | `core`, `safety` | `ai-gateway` |
| `apps/gatekeeper` | `core`, `browser`, `safety` | `db`, `auth-kit`, `ai-gateway` (it holds no data and no secrets) |
| `pipeline` | `core`, `db`, `detectors`, `browser`, `report`, `crawler`, `gatekeeper`, `profiler`, `safety`, `storage`, `auth-kit` (the worker is where credentials are opened), `inputs` (form testing builds its wrong values with the input engine), `api-testing` (the API inventory and checks), `replay` (recorded flows and change checks), `experience` (the lessons library: abstraction, curation and the experience round run in the scan) | `ai-gateway` (models come through the `ModelGateway` interface the app supplies), mail libraries (alerts go through an interface the app supplies) |
| `notify`, `client`, `storage`, `config` | nothing from `@proov/*` | — |
| `trackers` | `safety` (a team's own tracker address is checked like every address Proov opens) | anything else |
| `experience` | `core`, `ai-gateway` | anything else |
| `ui` | `tokens` | raw colors/sizes (lint rule) |
| `apps/*` | any package | each other |

Conventions: strict TypeScript; every package has its own tests; prompts live in `prompts/` with a version id, and every model call logs which version it used; no package reads env vars except through one config module.

## Infrastructure and regions

- **MVP:** one region, containers (workers scale horizontally), managed Postgres, object storage in the same region.
- Region choice is a founder decision; candidates are cloud regions in the UAE, Bahrain and Saudi Arabia. **Hypothesis:** availability and pricing of each provider's Gulf regions must be checked before choosing — not verified here.
- MVP runs in one Gulf region, but the code is **multi-region-ready from Phase 0**: every organisation has a region, storage and queues are addressed per region, nothing assumes one region. A **US region** is added when the first US customers sign up (US buyers will expect US or EU data hosting); full per-project region pin in Phase 5.
- Other sub-processors (reputation lookup, CDN/WAF, error tracking, inbound email) are listed by country in the DPA ([07](07-legal-and-resilience.md)).
- LLM traffic is a cross-border transfer when the model is hosted elsewhere — screenshots and page text may contain personal data. Until Phase 5: redact before sending (see below), disclose in the DPA, and offer AI-off mode. Phase 5: in-region or self-hosted inference for regulated buyers.

## Security and privacy

Full threat model and controls: [06 Security](06-security.md). Summary:

- Credentials and TOTP seeds encrypted at rest (envelope encryption), decrypted only inside the worker executor, **never** placed in model context, logs or reports. Built for passwords: AES-256-GCM per-secret data key wrapped by a master key derived (HKDF) from `VAULT_KEY`, both layers bound to the project; the API only seals and lists summaries; a changed `VAULT_KEY` makes old secrets unreadable and the dashboard asks for them again. Cloud KMS wrapping replaces `VAULT_KEY` when hosted.
- Redaction before any model call: password fields, inputs marked sensitive, emails/phones/IBANs/card numbers in text and screenshots (masked regions).
- Each scan runs in an isolated container + fresh browser context; no shared cookies or storage between customers.
- Artifacts retention: configurable, default 30 days for videos/traces, findings kept.
- Secrets found on customer sites are reported **redacted** (first/last 4 chars).
- Audit log of every agent action and every user action.
- SOC 2 is a Phase 5 goal; controls are documented from day one so the audit is easier later.

## Observability of our own system

- Per scan: stage timings, AI tokens and cost per stage, cache hit rate, number of candidates vs confirmed (raw FP rate), safety blocks, bot-protection blocks.
- Per prompt version: benchmark precision/recall (see [04 § Quality measurement](04-roadmap.md#quality-measurement)).
- Errors: one error tracker (e.g. Sentry) for API + workers.

## Hard cases and how we handle them

| Case | Handling |
|---|---|
| Cookie banners, newsletter pop-ups, chat widgets | Dismiss rules (common consent frameworks + text patterns in Arabic/English); record that a banner existed; test that "reject" works |
| Bot protection (Cloudflare, etc.), 403/429 | Mark "unverifiable", not broken; ask the customer to add our per-project bypass header to their WAF (IP allowlist only as fallback) |
| CAPTCHA | Never solve; "not testable" + instructions |
| SPA routing, infinite scroll, calendars | State abstraction, scroll caps, date-range caps |
| Shadow DOM, iframes (payment iframes) | Playwright pierces open shadow DOM; frame-aware locators; payment iframes only via sandbox profile |
| A/B tests and personalisation | Same step, different results across replays → flag "variant", not a bug; pin variant via cookie if customer allows |
| Geo-redirects and currency | Run from configured egress region; record locale/currency; test language switcher both ways |
| Multiple languages | Locale set comes from the site's config (e.g. en only, ar+en, ar+fr). Test each locale on representatives; compare structure across locales (missing translations, untranslated strings). "Mixed-language" only flags languages outside the site's locale set. Arabic gets the RTL pack, English gets the English/US pack (spelling/grammar as suggestions, US formats when the market is US); other languages get structure checks. Reports in Arabic or English per organisation |
| Locale on a sibling host (`ar.example.com`) | Same project; host is part of the page key; verified with the parent domain |
| Already-live sites | Same checklist, reported as a **health verdict** instead of a go-live verdict |
| User-generated content (reviews, listings) | Detected by template region; excluded from content-quality findings; PII masked in evidence; still checked for injected spam and compromise |
| Huge sites (100k+ pages, infinite scroll) | Page cap + cluster sampling; light checks on a sample per cluster; coverage % reported honestly; price includes a size factor |
| File uploads | Sample-file pack: valid image/PDF, oversize, wrong type, Arabic filename, zero-byte |
| Downloads (invoices, PDFs) | Verify download starts, file opens, key fields present |
| Emails triggered by flows | Captured in our inbox; check links work, language, RTL rendering, Arabic text intact, sender name. Real Gmail/Outlook rendering (esp. Outlook RTL) is harder — flagged as a known limitation / later test |
| WebSockets / real-time | Observe; don't assert timing-sensitive UI without waits on state |
| Timezones and dates | Run in the site's timezone and one other; check date display, "today", end-of-month, Friday/Saturday weekends |
| Maintenance / error pages mid-scan | Detect, pause, retry later; never report an outage window as dozens of bugs |
| Staging behind VPN | Phase 5 self-hosted runner; otherwise "not reachable" |

## Rules enforced in code

Borrowed from the ShopHawk discipline: every important rule has a check that blocks violations, not just a sentence in a prompt.

| Rule | Enforced by |
|---|---|
| No finding without oracle, evidence, reproduction count | Finding schema validator — rejects at write time |
| S1/S2 require 3/3 and 2/2 reproductions | Validator + verification state machine |
| Weak oracle ⇒ cannot be `bug` | Validator maps oracle strength → allowed finding type |
| Model never sees secrets | Executor placeholder injection + redaction test suite |
| No destructive or payment action on prod | Safety layer (action + network guard) with its own test suite |
| Budget never exceeded | Ledger check before every model call |
| Prompt changes don't lower quality | CI runs the bug zoo + mutations several times per change; a drop beyond the tolerance band blocks merge |
| Heals never silent; assertions never healed | Replayer state machine + heal_proposal review flow |
| No write on production outside permissions | Network guard default-deny + test suite with icon-only delete buttons, API-only buttons, GraphQL mutations |
| No submission over the cap | Safety layer counter per form per scan |
| Verdict is never decided by a model | Verdict function in `core` (pure code) with its own tests; report refuses a verdict not produced by it |
| No security details to unverified requesters | Report builder strips security/compromise sections for unverified domains; test in CI |
