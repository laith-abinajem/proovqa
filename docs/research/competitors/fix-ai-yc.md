# Fix AI (YC F24): competitor notes

Researched 2026-10-29 for Proov (proovqa.com). Read-only: no sign-ups, forms or contact.

> **Bottom line.** "Fix AI (Y Combinator)" is **Fix AI, YC Fall 2024 (F24)**, website `tryfix.ai`, founded by Arav Seth and Kesav Kosana. It sold **fully managed AI agents that walk a website's core flows (sign-up, onboarding) like a real user and flag visual and functional bugs after each step, with no predefined assertions**. Despite the name, it **did not fix code**. There is no repo connection, no code patches and no pull requests. **The company has left QA.** The same YC company record (id 30112) was renamed **BookMyFlight** (flight booking) by 2025 and then **Vaya** (travel deals). `ycombinator.com/companies/fix-ai` now 301-redirects to `/companies/vaya`, and `tryfix.ai` does not respond. It is a dead competitor, but its product ideas are still worth taking.

---

## 0. Identification and confidence

**Confidence: high (about 90%)** that the user means Fix AI (tryfix.ai, YC F24). It is the only YC company named "Fix AI" in AI QA or testing that I could find, and YC's own records name it so.

Evidence chain:

| Evidence | Source |
|---|---|
| YC launch "Fix AI - Automatically find bugs on your website", posted 2024-11-08 by Arav Seth, company `fix-ai`, batch `f2024`, website `https://tryfix.ai` | Archived launch JSON: [web.archive.org 2024-11-19](https://web.archive.org/web/20241119121634/https://www.ycombinator.com/launches/MCz-fix-ai-automatically-find-bugs-on-your-website) |
| YC company page: name "Fix AI", batch F24, team size 2, San Francisco, partner Diana Hu, LinkedIn `tryfixai`, X `tryfixai` | [archive 2024-11-27](https://web.archive.org/web/20241127005232/https://www.ycombinator.com/companies/fix-ai), [archive 2025-02-09](https://web.archive.org/web/20250209174009/https://www.ycombinator.com/companies/fix-ai) |
| The same launch post, archived 2025-10-11, now shows the company as **BookMyFlight** ("We make booking a flight as easy as booking an Uber.", bookmyflight.ai), same company id 30112 | [archive 2025-10-11](https://web.archive.org/web/20251011134004/https://www.ycombinator.com/launches/MCz-fix-ai-automatically-find-bugs-on-your-website) |
| Live today: `https://www.ycombinator.com/companies/fix-ai` returns **301 to `/companies/vaya`**; `/companies/bookmyflight` returns 301 to `/companies/vaya`; the launch URL returns 302 to the YC homepage | `curl -sS -o /dev/null -w "%{http_code} -> %{redirect_url}"` run 2026-10-29 |
| Vaya (YC Fall 2024): "Discover your next vacation for less.", founders Arav Seth and Kesav Kosana, team of 2, flyvaya.com | [ycombinator.com/companies/vaya](https://www.ycombinator.com/companies/vaya) |
| `https://tryfix.ai` is not reachable (`curl: (35) SSL_connect: SSL_ERROR_SYSCALL`; WebFetch "Socket is closed", 2026-10-29). The last archived 200 response of the homepage is 2025-01-21 | Wayback CDX for `tryfix.ai` |

Other candidates, briefly:

- **fixa** (YC Fall 2024, fixa.dev): "Fix your voice agents faster". It finds bugs in **AI voice agents** (hallucinations, interruptions, transcription and sentiment errors) and suggests prompt changes. It has an open-source Python test package. This is not website QA. The `/companies/clarus` slug now redirects to `/companies/fixa`. Sources: [YC page](https://www.ycombinator.com/companies/fixa), [launch](https://www.ycombinator.com/launches/MG7-fixa-fix-ai-voice-agents-faster), [Show HN (mirror)](https://hn.svelte.dev/item/42783438).
- **fixai.dev** is unrelated: a consumer-rights browser game, with no YC tie ([fixai.dev](https://fixai.dev/)).
- YC companies that really **auto-fix** (closer to the word "Fix"; listed for context only, not researched in depth): Autosana (S25), which runs E2E tests from diffs and puts "video proof that a feature or fix works" in PRs ([YC page](https://www.ycombinator.com/companies/autosana)). Reason Machines is described in a YC directory search snippet as reproducing bugs and shipping "review-ready PRs with recordings and logs". *Unverified: I did not open its page.*

---

## 1. What the product is, who it is for, batch, founders, funding

- **One-liner (YC):** "AI agents that navigate websites like real users to find bugs" ([YC page archive](https://web.archive.org/web/20241127005232/https://www.ycombinator.com/companies/fix-ai)).
- **Long description (YC, verbatim):** "Fix AI automates frontend QA testing using AI agents that simulate real users on websites. With simple natural language prompts, e.g. "make sure the onboarding flow works", our agents walk through flows and visually interact with the site to ensure critical bugs never reach users." (same source).
- **For whom (their claim):** "If you're trying to ship fast and can't afford to have your website break". This means startups and product teams with no dedicated QA staff ([launch](https://web.archive.org/web/20241119121634/https://www.ycombinator.com/launches/MCz-fix-ai-automatically-find-bugs-on-your-website)).
- **Business model:** **Fully managed service.** "Fix AI is fully managed. Share your website with us, and we'll build and run high-quality tests for you … Zero setup or maintenance from your end." (landing copy in the archived site bundle [index-t-3QLRF5.js, 2024-12-20](https://web.archive.org/web/20241220072524id_/https://www.tryfix.ai/assets/index-t-3QLRF5.js)). The launch says: "**we set up all tests for you** and run them on your preferred schedule".
- **Batch:** YC Fall 2024 (F24). Primary partner Diana Hu. Founded 2024. San Francisco. Team of 2 (YC page archive).
- **Founders (YC bios, verbatim):**
  - **Arav Seth:** "Worked at a startup backed by Daniel Gross building LLM applications. Created an app for my campus that got 80k+ user sessions." [LinkedIn](https://www.linkedin.com/in/aravseth).
  - **Kesav Kosana:** "Previously worked at a startup backed by Daniel Gross building LLM applications. Then worked on data engineering at Legalist (YC S16)." [LinkedIn](https://linkedin.com/in/kesavkosana), [X](https://x.com/kesavkosana). His LinkedIn title now shows "Vaya" (search result title for [linkedin.com/in/kesavkosana](https://www.linkedin.com/in/kesavkosana/)). Latka lists him as "Founder & CEO" ([getlatka](https://getlatka.com/companies/tryfix.ai)).
- **Funding:** none disclosed. *Hypothesis:* they took YC's standard deal, which is "$500,000 … gives YC 7%": $125k on a post-money SAFE plus $375k on an uncapped MFN SAFE ([ycombinator.com/deal](https://www.ycombinator.com/deal)). Crunchbase lists a pre-seed stage (search snippet only; the page returned 403 to fetch: [crunchbase](https://www.crunchbase.com/organization/fix-ai)). Dealroom shows an enterprise value of "$500–750k" for **BookMyFlight** (search snippet, paywalled: [dealroom](https://app.dealroom.co/companies/bookmyflight/team)). Treat it as an estimate.
- **Unreliable sources, excluded from the facts above:** Extruct's F24 list shows the entry as "Candid (tryfix.ai)", founded 2023, "Series A", with mismatched investors ([extruct](https://www.extruct.ai/data-room/ycombinator-companies-f24/)). The data looks corrupted. nocap.blog profiles a 16-year-old TED speaker named "Aarav Seth" ([nocap.blog](https://nocap.blog/founder/arav-seth/)), which looks like a different person conflated with this founder.

### Timeline (from archive captures)

| Date | Event | Source |
|---|---|---|
| 2024-10-05 | tryfix.ai is live. Tagline "Your AI QA Engineer." with "Book a demo" (Calendly) and a manual flow builder that picks click coordinates from a screenshot | [archived bundle](https://web.archive.org/web/20241005223013id_/https://tryfix.ai/assets/index-Ezs2ssdS.js) |
| 2024-11-08 | Launch YC post and Tella demo video (1:41, 3,583 views when fetched) | [launch](https://web.archive.org/web/20241119121634/https://www.ycombinator.com/launches/MCz-fix-ai-automatically-find-bugs-on-your-website), [Tella](https://www.tella.tv/video/fix-ai-product-demo-9luw) |
| 2024-11-19 | Launch has 372 YC upvotes | same archive |
| 2024-12-20 | Most complete product build archived (Runs, Bugs, Flows, video BETA, bug-preview pages) | [archived bundle](https://web.archive.org/web/20241220072524id_/https://www.tryfix.ai/assets/index-t-3QLRF5.js) |
| 2025-01-21 | Last archived 200 response of tryfix.ai | Wayback CDX |
| 2025-02-09 | YC page still says "Fix AI" | [archive](https://web.archive.org/web/20250209174009/https://www.ycombinator.com/companies/fix-ai) |
| 2025-07-20 | First capture of bookmyflight.ai | [archive](https://web.archive.org/web/20250720125131/https://bookmyflight.ai/) |
| 2025-09 to 10 | YC record renamed BookMyFlight; `fix-ai` slug 301s | Wayback CDX for `/companies/bookmyflight` and `/companies/fix-ai` |
| 2026-02 | Renamed Vaya (flyvaya.com) | Wayback CDX for `/companies/vaya` |

---

## 2. How it worked end to end

### What the customer gave them
- A **website URL** plus a **natural-language description of the flows** to test (for example "create an account and finish onboarding"). This came through a sales call or demo, not a self-serve sign-up. Landing CTA: "Find bugs on my website: Give us your URL and we'll run our agent on your website to find potential bugs!", which captured URL and business email and then opened a cal.com booking with `?website=` prefilled (archived bundle 2024-12-20).
- **Test data and credentials** as "flow variables" (key, value, description), for example "Email to use to sign in" (same bundle).
- **No repo, no CI, no app install, no SDK.** None of the archived bundles from Oct, Nov or Dec 2024 contains any GitHub, GitLab, CI, Slack, Jira, Linear or webhook integration UI (string search; this is absence of evidence, not proof).

### How flows were authored (internally, by Fix AI staff)
From the Dec 2024 client code, the **"Flows" tab and flow links are only rendered for users whose email ends with `tryfix.ai`**. Customers saw only **Runs** and **Bugs**. Authoring was an **AI-assisted, human-in-the-loop recorder**:

1. Create a flow with `{name, goal, url}`. Example goal in the UI placeholder: "Search for a home in Cleveland for two people from Sep 5 to Sep 8" (Nov 2024 bundle).
2. A WebSocket to `fix-ai-server.fly.dev/create-flow-items` carries the actions `PROPOSE_ITEM`, `SAVE_ITEM`, `EDIT_ITEM`, `RUN_FROM_START`. The server **proposes the next step** and returns a **screenshot of the browser after executing it**.
3. The operator can **Approve step**, **Send Feedback** ("Enter feedback for this step…"), **Generate next step**, add an **assertion** in plain English (placeholder: "The search bar is visible."), **Test assertion** and see Passed or Failed immediately, and then **Save** it (Nov 2024 bundle).
4. Each item is typed (zod schema in the Dec 2024 bundle):
   - `interaction_type`: `navigate | hover | click | type | scroll | keypress | upload | done | move | back | refresh_page`
   - Common fields: `description`, `num_seconds_wait_before`, `num_seconds_wait_after`, `optional`
   - click and hover: `selector` plus a **`use_claude`** boolean. *Inference:* this is selector-first replay with an LLM (Claude) fallback for locating the element.
   - scroll: pixel amount and direction, or "Scroll Until Element is at Top/Bottom"
   - type: `text` or a `variable_name` (secret or test data)
   - keypress: `key`
   - Assertion items: `assertion_prompt` (free text)
   - The editor has "Preview Step", "Save Step" and "Save all".

### How bugs were found (their explanation)
- Launch post (claim): "After executing an action (e.g. a click or keystroke), the agent ensures everything on the site is visually consistent and that the action worked as intended. Any visual, functional, or miscellaneous bugs are flagged and reported in real time—no predefined assertions or rigid rules required."
- Demo transcript (reconstructed from the Tella page's word timings, [Tella](https://www.tella.tv/video/fix-ai-product-demo-9luw)): the founder **planted two bugs** in their own sign-in page after recording the flow. One was a link reading "Don't have an account? Sign in" instead of "Sign up". The other was "Continue" redirecting to a 404 instead of the dashboard. He replays the flow live and the agent catches both. His words: "how it works is it just looks at a screenshot and it analyzes if the action taken matches up with what's on the page. And if it doesn't, it reports a bug without requiring any predefined assertions."
- So the detection model was **(a)** an implicit check per step that the screenshot after an action is consistent with the action's intent, plus **(b)** optional explicit natural-language assertions.

### Reproduction and verification
- Every run is a **deterministic replay of the saved items**, with a **screenshot after every step** and (BETA) a **video clip for every step**. That is the reproduction artifact.
- I found **no evidence of a separate verification pass** (re-run to confirm, a second judge, or human triage) in the client code. *Hypothesis:* because the service was managed, the founders reviewed bugs by hand before customers saw them. Not verified.
- Run statuses: `running | success | fail | error`. Per-item statuses are the same. A failed item shows the badge **"Step Failed"** for an action step and **"Bug"** for an assertion (Dec 2024 bundle).

### Auto-fix
- **None found.** No code access, no patch generation, no PR creation in any archived build, and no auto-fix claim in the YC launch, the YC description or the demo. The "Fix" in the name is branding.

### Scheduling
- Launch claim: tests run "on your preferred schedule". The client UI has no schedule controls (no cron or schedule strings outside library code in the Dec 2024 bundle), so *inference:* staff configured schedules on the backend.

### Tech stack observed in the archived bundles
React single-page app; Supabase auth (`sb-…-auth-token`); API and WebSocket on Fly.io (`fix-ai-server.fly.dev`); zod schemas; zustand state; PostHog analytics with session recording. Screenshots and video were served by URL.

---

## 3. Feature inventory

The source is the archived tryfix.ai client bundles unless a line says (claim), which means vendor marketing.

**Testing engine**
1. Goal-driven browser agents that "navigate your website just like real users" (claim).
2. A visual and functional check after every action, with no predefined assertions (claim, and shown in the demo).
3. Optional assertions in plain English, with an instant "Test assertion" that returns Passed or Failed.
4. Typed action vocabulary: navigate, hover, click, type, scroll (by pixels or until an element reaches the top or bottom), keypress, upload, move, back, refresh_page, done.
5. Per-step `wait before (s)` and `wait after (s)`.
6. `optional` steps.
7. Selector targeting with an LLM fallback (`use_claude`), *inferred from the field name*.
8. Flow variables (key, value, description) injected into type steps, used for credentials and test data.
9. AI-assisted flow recorder: propose, approve or give feedback, generate next step, preview step, run from start.
10. Early (Oct 2024) manual recorder: click the screenshot to pick X and Y coordinates, "Reload Screenshot (R)", "Run All".

**Runs and reporting**

11. Runs list: name, flow, created date, status icon, and a "Replay" button.
12. Flows list: name, URL, last run time, last run status, and "Run" and "View" buttons. The Run button shows a spinner while a run is in progress.
13. Run detail page: header with run name, flow name and URL; numbered step list on the left; on the right, "Browser after executing current step" screenshot, or "Video of current step/assertion" with a Video **BETA** toggle; arrow-key navigation between steps; deep links to a step via `?item_id=` or `?item=`; error text under each item ("Error: …"); "Step Failed" and "Bug" badges; "Run Failed" badge.
14. A "Why did this run fail?" popover: plain-English failure reason that renders backticked text as `code`. In the Nov 2024 build it was **hardcoded for two demo run IDs**. In the Dec 2024 build the reason is always `null`, so the popover never shows (see §6).
15. Live polling of a running run every second, with screenshots and videos preloaded for smooth stepping.
16. Bugs list: Description, Caught At, Flow, Run, and a "View" button that deep-links to the exact failing step (`/runs/{id}?item_id={run_item_id}`).
17. Multi-tenant organizations with an org switcher for Fix AI staff.

**Go-to-market tooling (internal, but shipped in the same app)**

18. **Public bug-preview pages** at `/bug/{slug}`, no login needed. They show the bug description, the URL, and a screenshot or an autoplaying, muted, looping video.
19. **Internal "Submit Bug" tool** to create a bug preview from a description, URL and an uploaded image or video, plus lead fields (first name, email, company, lead type "P1 inbound lead" or "Outbound lead"). It pushes the lead to **SmartLead** (cold-email tool) and pre-writes the email line "I was looking at your website today and found a bug that I wanted to share: {description}." In other words, **they found bugs on prospects' sites and cold-emailed them a link to a bug video.**
20. Landing widget "Find bugs on my website": URL plus business email (free-mail domains such as gmail, yahoo, outlook and qq are rejected with "Please use a business email!"). It records an inbound lead with `preferred_contact_method` set to email or call; the call path opens cal.com with the website prefilled.

**Not found (absence in all three archived bundles):** Slack, GitHub, GitLab, CI or GitHub Actions, Jira, Linear and webhook integrations; severity or priority fields; pricing; mobile app testing; accessibility, performance, security or SEO checks; multi-language or RTL checks; public API; exports (PDF or CSV); comments or assignment; mobile-width dashboard ("This site is currently only available on desktop screen sizes.").

---

## 4. Bug report and output format

From the Dec 2024 client code:

- **Bug record:** `description` (one line, e.g. placeholder "Search button not working"), `created_at` ("Caught At"), `flow_name`, `run_name`, `run_id`, `run_item_id`.
- **Evidence for each bug:** the run item that failed, with its **screenshot after the step**, an optional **video clip** of that step, the **item text** (the step `description` or the `assertion_prompt`), and `error` text.
- **Run-level failure reason** (demo builds only): a plain-English paragraph that quotes the failing item and the observed reality. Two examples hardcoded in the Nov 2024 bundle:
  - "The item that failed was `2. The catalog owner's name is clearly displayed.` This item failed because the header of the page is missing the owners name, and shows `'s catalog` instead."
  - "The item that failed was `7. There are job postings listed.` This item failed because there are no job postings visible on the Careers page, even though the link to the page in the website footer says there are two openings."
- **Public bug preview:** title "Bug: {Description}", URL (with protocol and www removed), a large screenshot or looping video.
- **No** severity, priority, category, steps-to-reproduce list (the run's step list serves as the repro), environment or browser metadata, or expected-vs-actual fields.

---

## 5. Pricing and plans

- **No public pricing.** No pricing page, plan names or amounts in any archived bundle (string search on Oct, Nov and Dec 2024 builds). Every CTA is "Book a demo" or "Chat with a founder" (cal.com/team/fix-ai/demo; earlier calendly.com/fix-ai/30min). Latka shows no revenue or pricing ([getlatka](https://getlatka.com/companies/tryfix.ai)).
- Model: sales-led, fully managed service. *Hypothesis:* custom monthly retainer per customer; not verified.

---

## 6. Weaknesses, complaints, limits

**Public sentiment.** There is almost none. No Launch HN or Show HN (HN Algolia search returned 0 hits for `tryfix.ai` and for "Fix AI" bug-finding queries: [hn.algolia.com](https://hn.algolia.com/api/v1/search?query=tryfix.ai)). I found no Product Hunt launch, Reddit threads or reviews. The YC launch drew 372 to 381 upvotes. The demo video has about 3.6k views. That small footprint is itself the finding.

**Weaknesses (observed or reasoned):**
1. **Defunct.** They pivoted out of QA within about 8 months of launch. The site is down and the YC record is now a travel startup. Anyone who bought it has been orphaned.
2. **Not self-serve.** Customers could not author or edit flows; the Flows tab was rendered only for @tryfix.ai staff. Onboarding was call-gated with business email only. This does not scale and is slow to first value.
3. **Flow-scoped, not site-wide.** It only tests the flows someone wrote down. It has no crawl of every page and no checks for accessibility, performance, security headers, responsive layout, SEO, RTL or i18n, or payments beyond scripted flows.
4. **Single-screenshot LLM judgement.** "Looks at a screenshot and analyzes if the action matches" invites false positives (layout shifts, slow loads, A/B variants) and misses non-visual bugs (console errors, failed XHRs, wrong data). There is no evidence of a verification pass.
5. **Features unfinished at the time:** video was BETA; the failure-reason explainer was hardcoded for demo runs (Nov 2024) and nulled out (Dec 2024); the dashboard was desktop-only.
6. **Thin bug model.** No severity or priority, no expected-vs-actual, no environment info, no integrations (Slack, Jira, Linear, GitHub), no export. Bugs cannot be pushed into a team's workflow.
7. **Security hygiene lapse.** The Nov 2024 public bundle hardcoded **test-account credentials for a GitHub bot account** in the flow-variables dialog (value redacted here). That is a red flag for a product that asks customers for their own login secrets.
8. **The outbound "free bug" cold-email motion** (SmartLead plus unsolicited bug videos) can read as spammy. It also only works if the bug is real, and they had no automated verification.
9. **Two-person team, no visible funding** beyond what YC's standard deal implies. There was no depth to support customers.

---

## 7. What is great and worth copying: concrete, buildable specs

Ranked by how much each would strengthen Proov. Each item is our design, inspired by what Fix AI did.

### 7.1 Action-outcome verifier: "did this action do what it intended?" (no assertions needed)
- **What:** after every agent action, judge whether the page's new state matches the action's intent. This catches bugs such as a "Sign up" link labelled "Sign in", "Continue" leading to a 404, or a header showing "'s catalog".
- **Build:** for each step, store `intent` (the agent's own sentence, e.g. "click Continue → expect dashboard"), plus `pre` and `post` screenshots, URL, HTTP status, DOM text diff, console errors and failed network requests. Run a judge prompt over the intent, both screenshots and a structured diff. It returns `{verdict: ok|suspect, reason, evidence_regions[]}`. Treat `suspect` only as a candidate; Proov's verification stage (§7.2) promotes it to a bug.
- **Why it beats Fix AI:** add the non-visual signals (status codes, console, network) and a second pass, so we keep their recall without the false positives.

### 7.2 "Step Failed" vs "Bug" split, plus `fail` vs `error` run states
- **What:** never report an agent or infra failure as a product bug.
- **Build:** item outcomes are `passed | step_failed` (the agent could not act: element missing, timeout, captcha) `| bug` (the action ran but the outcome is wrong) `| error` (our infrastructure). Only `bug` items enter the verified-bugs pipeline. Re-run `step_failed` items with a fresh session and a different strategy (selector, then vision, then keyboard) before giving up. Show a separate "coverage gaps" list so the go-live verdict states what was not tested.

### 7.3 Step-by-step replay viewer with deep links
- **What:** a run page with a numbered step list on the left and, on the right, the "browser after this step" screenshot, a per-step video toggle, ↑/↓ keyboard stepping, and every bug linking to `/runs/{id}?step={n}`.
- **Build:** record a Playwright trace or video per step (`page.video()` per context, or CDP screencast cut by step timestamps), store per-step screenshot URLs, and preload them as blob URLs for instant stepping. The bug card's "View" opens the run at the failing step.

### 7.4 Plain-language failure explanation that quotes the UI, plus cross-page consistency checks
- **What:** a format like "Expected: `There are job postings listed.` Observed: the Careers page shows none, **even though the footer link says there are two openings**."
- **Build:** (a) a template for each bug with `expected` (quoted), `observed` (quoted on-screen text, shown as `code`), and `evidence` (screenshot crop plus URL). (b) A **claims ledger** collected during the crawl: pull numeric and factual claims from nav, footer and badges ("Careers (2)", "Cart (3)", "Free shipping over 200 SAR", "4.8★ from 1,200 reviews") with the page each one points to. Then verify each claim on the destination page and flag contradictions. This is cheap, high precision and catches bugs that per-page checks never see.

### 7.5 Public, shareable single-bug page
- **What:** `/bug/{slug}` without login, showing title, URL and a muted, autoplaying, looping clip or screenshot. A busy founder or developer can see the bug in five seconds.
- **Build:** an unguessable slug (128-bit) with `noindex`, an optional expiry and a revoke button. Use a 3 to 8 second clip cut around the failing step, plus a poster image. Add Open Graph tags so the link unfurls well in Slack and WhatsApp. Add a "Get the full report" CTA.

### 7.6 "Free bug" growth loop (inbound version, not cold spam)
- **What:** Fix AI's loop was URL → agent finds a bug → bug-preview link → email. Copy the mechanics but keep it opt-in.
- **Build:** the landing page takes a URL and a business email (reject free-mail domains as they did) and runs a short scan. The email shows **one verified bug publicly** (as in §7.5) plus a count ("we found 7 more, including 2 critical") behind sign-up. Offer two paths, as they did: "email me results" or "book a call", the second with the website prefilled. Only email the person who submitted the URL.

### 7.7 Customer-pinned critical flows, built with an AI recorder
- **What:** besides the full crawl, let customers pin the flows that make money (checkout, sign-up, booking). Proov re-runs them on every scan.
- **Build:** the user enters a goal and start URL. The agent proposes one step at a time with a live screenshot. The user can approve, give feedback ("use the Arabic language toggle first"), or add an assertion in plain English with an instant test that returns Passed or Failed. Save it as a typed step list. Unlike Fix AI, make this **self-serve**.

### 7.8 Flow variables and secrets vault
- **What:** test credentials, test cards and OTP inboxes as named variables, referenced by steps (`{{login_email}}`).
- **Build:** store them encrypted per project (KMS); inject them server-side only; mask them in screenshots, videos and logs (blur input fields typed from secrets); never put them in client bundles. Fix AI shipped a credential in its public JS.

### 7.9 Deterministic replay: selector first, vision fallback, with optional steps and waits
- **What:** cheaper and less flaky re-runs.
- **Build:** each saved step stores a stable selector (role and name, test-id, text), a bounding box and a screenshot crop. Replay tries the selector first, then falls back to vision or an LLM locator (Fix AI's `use_claude` flag), and when the fallback succeeds it heals the stored selector. Support `optional: true` for cookie and consent banners or popups, and per-step `wait_before` and `wait_after`.

### 7.10 Scheduled monitoring with last-run status
- **What:** after go-live, re-run pinned flows on a schedule, with a flows table showing last run time and a pass, running or fail icon, plus a one-click "Run now".
- **Build:** a cron per project, alerts only on newly verified bugs (with deduplication by fingerprint: URL pattern, step and normalized expected text), and a status page.

**Bonus, as a sales asset:** a **planted-bug demo**. Fix AI's demo seeded two bugs into its own sign-in page and caught them live. Proov can host a public "bug zoo" site with seeded RTL, Arabic, payment, accessibility and security-header bugs and show recall live, which proves the "verified bugs only" claim.

---

## 8. Auto-fix: what they had, and how Proov could do it

- **Fix AI had no auto-fix.** No repo or GitHub connection, no patch or PR, no "suggested fix" field (§2, §3).
- **What Proov could build (our design, not Fix AI's):**
  1. **"How to fix" for every verified bug, with no repo access.** Generate a fix from the evidence by bug class: missing security header gives a ready config snippet for Nginx, Apache, Cloudflare, Vercel or Netlify; a contrast failure gives the exact CSS token change; missing `dir="rtl"`, `lang="ar"` or mirrored icons give an HTML or CSS diff that uses logical properties (`margin-inline-start`); a broken link gives the URL to replace and where it appears. Each fix includes the selector and the DOM snippet.
  2. **Optional GitHub App for real patches.** The customer installs it on the repo. For each bug, map DOM to source (by searching the repo for unique text, class names or component names), have a coding agent produce a minimal diff, run their tests and a Proov re-verification of the bug against a preview deploy, and open a PR with the bug-preview clip as before and the re-run clip as after. Never push to the default branch.
  3. **"Fixed?" re-check button** on each bug that re-runs only the steps that reproduce it, then closes the bug with a passing clip.
- Peers already moving this way (context only): Autosana's "video proof that a feature or fix works" in PRs ([YC page](https://www.ycombinator.com/companies/autosana)).

---

## Method and evidence notes
- The YC pages are Inertia apps; facts were read from the `data-page` JSON in Wayback snapshots, retrieved with `curl` using the `id_` raw mode.
- tryfix.ai was a React single-page app with no server-rendered copy. All product and UI facts come from the three archived JS bundles ([2024-10-05](https://web.archive.org/web/20241005223013id_/https://tryfix.ai/assets/index-Ezs2ssdS.js), [2024-11-09](https://web.archive.org/web/20241109072219id_/https://www.tryfix.ai/assets/index-Dwt6_GXN.js), [2024-12-20](https://web.archive.org/web/20241220072524id_/https://www.tryfix.ai/assets/index-t-3QLRF5.js)). I extracted strings and read the code around them. "Not found" claims mean "absent from these bundles", not proof the feature never existed server-side.
- The demo transcript was rebuilt from the word-level transcription data embedded in the public [Tella page](https://www.tella.tv/video/fix-ai-product-demo-9luw). The YouTube copy ([7K3jRZukH8E](https://www.youtube.com/watch?v=7K3jRZukH8E), title "Fix AI: Find bugs before your users do") exposed no description when fetched.
- Downloaded material is kept for reference in `/tmp/claude-1000/-home-laith-shophawk-crm-web/6218ee71-a23b-4966-aa17-cd8c69b22825/scratchpad/` (session scratch, not durable).
