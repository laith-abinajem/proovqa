# Competitor research: Testers.ai

Research date: 2026-10-29. Read-only: no accounts were created, no forms were submitted, no runs were started. All pages were fetched on 2026-10-29 unless a date is given. Statements the vendor makes about itself are marked **(vendor claim)**. Our own interpretation is marked **Hypothesis:** or **Our assessment:**. Public sample artifacts the vendor hosts (demo output directory, public example reports) were downloaded and inspected directly. Those are primary evidence of what the product outputs.

---

## 0. TL;DR

- Testers.ai (Testers.ai, Inc., US, CEO Jason Arbon) is **one company running many overlapping AI-QA products**: a URL-in cloud scanner ("Classic Testers.ai" / "Jank Cloud", reports at `reports.testers.ai`), a coding-agent plugin ("CARBON" with an AI test manager persona "Jay"), an older downloadable CLI/desktop client, an SDK for existing test frameworks, a "Standard Checks" REST API, a fine-tuned "TAI" LLM API, an iOS Safari extension, a games-testing demo, and a human services arm (IcebergQA). Pricing differs from page to page.
- The cloud product is the closest to Proov. You paste a URL, an AI "scan" drafts a steering plan, you toggle features/checks/personas/tests/bots, about 21–30 AI "testers" run in parallel, and a report arrives in about 15 minutes (vendor claim). The report has a 0–100 score, issues with paste-ready fix prompts, persona feedback, generated test flows with step screenshots, per-viewport responsive analysis and a category peer benchmark.
- **The biggest weakness is verification.** Bug "confidence" is an LLM self-rating. The vendor's own public showcase reports contain clear false positives at confidence 9–10, and in the older demo the issues even passed a "test manager review" step. Three examples: the tool's own injected audit scripts crashing and being reported as the customer's P8–P10 bug (on both Starbucks and Bing), a "deal dates are in the past" bug that is provably wrong, and CSP flagged as missing because headers were "not visible in the provided artifacts". Proov's "verified bugs only" position directly exploits this.
- Traction signals are thin: Product Hunt 6 upvotes and no reviews, G2/GetApp 0 reviews, the CARBON GitHub repo has 2 stars, and the npm MCP package had 297 downloads in its first month.

---

## 1. What the product is and who it is for

### Company and people
- **Testers.ai, Inc.**, a US company governed by California law ([Terms](https://testers.ai/terms), effective 2026-05-09). The same terms cover `icebergqa.com`.
- **Jason Arbon, CEO.** Formerly worked on search and Chrome testing at Google and Microsoft, and on crowd testing at uTest/Applause. Founded **test.ai**, whose funding was "led" by "Google's AI investment arm" ([TestIstanbul bio](https://testistanbul.org/?p=10896)). Co-authored *How Google Tests Software* ([TechWell](https://www.techwell.com/users/jason-arbon)). A 2024 HN commenter called it "Test.ai (now aka Testers.ai)" ([HN](https://news.ycombinator.com/item?id=41927313)). Earlier brand: Checkie.AI. `checkie.ai` now redirects to `testers.ai` (verified by curl on 2026-10-29).
- **IcebergQA** is the services arm, pairing "Latest AI QA technology from testers.ai" with "Experienced QA experts from XBOSoft" ([icebergqa.com](https://icebergqa.com)). The cloud page names "Jason Arbon and Phil Lew" as the experts ([cloud workspace](https://testers.ai/cloud-workspace.html)).

### Product lines found (late 2026)

| Product | What it is | Who it is for | Status |
|---|---|---|---|
| **Testers.ai Cloud / "Classic Testers.ai" / "Jank Cloud"** | Paste a URL and get an AI-drafted, user-steered plan; cloud agents test the site; the report arrives by email and at `reports.testers.ai/r/<id>` | "QA, product, and anyone who wants the full UI" ([cloud](https://testers.ai/cloud-workspace.html)) | Live; free sample; paid plans |
| **CARBON** (with "Jay", an AI test manager) | Plugin/MCP harness that turns a coding agent (Claude Code, Codex, Cursor, Antigravity) into a tester | "Developers and AI coding workflows" ([CARBON home](https://testers.ai/)) | Free MIT edition; Pro paid; "CARBON Cloud" private beta |
| **Downloadable `testers` client** (CLI + desktop app, v0.9.x) | Local binary pointed at a URL; generates and runs AI checks; writes HTML/PDF/JSON/video locally | Testers, CI/CD, regulated orgs wanting on-prem | Older; build links reference 0.9.9 ([copilot page](https://testers.ai/copilot.html)) |
| **Testers.AI SDK** (beta 0.1.x) | Adapters that add AI checks to existing pytest/Playwright/Cypress/Selenium/JUnit/NUnit/RSpec suites | Test automation engineers | Public beta; installed from downloaded archives, not package registries ([SDK docs](https://testers.ai/sdk/docs.html)) |
| **Standard Checks API** | REST endpoint: send a screenshot and get bugs from named AI testers | Selenium/Playwright/Cypress/Eggplant users | Live docs ([api.html](https://testers.ai/api.html)) |
| **TAI LLM API** | OpenAI-compatible "QA-tuned" model: `tai-1`, `tai-1-balanced`, `tai-1-fast` | Builders | Early access (vendor claim) |
| **Claude Code plugin (older)** | `/bug-check`, `/test-cases`, `/persona-feedback` | Claude Code users | Docs page live ([claude/](https://testers.ai/claude/)) |
| **"Exploratory" iOS/iPad Safari extension** | AI agents explore the open page and return a severity-ranked bug report | Manual testers | App Store page returned 404 on 2026-10-29; known only from a search snippet (see §3.9) |
| **CARBON for Games** | Demo: AI drives a physical iPhone controller to test a Netflix Tetris game | Game studios | Demo only ([games](https://testers.ai/ai-test-netflix-games.html)) |
| **jank.ai** (`cotestpilot.ai` redirects here) | "Validation that keeps up with your coding agent"; `/jank` commands | Coding-agent users | Request-access page ([jank.ai](https://jank.ai)) |
| **IcebergQA** | Human-plus-AI managed QA, "reviewLoop", 30-day "AI QA Capacity Sprint" | Teams wanting done-for-you QA | Services ([icebergqa.com](https://icebergqa.com)) |

**Our assessment:** the 2026 positioning has shifted toward "QA for your coding agent" (CARBON, jank). The URL-in cloud scanner, which competes directly with Proov, is now presented as "Classic". The homepage `testers.ai/` now serves the CARBON page.

---

## 2. How it works end to end

### 2.1 Cloud ("Classic Testers.ai" / Jank Cloud), the closest analogue to Proov
Source: [cloud-workspace.html](https://testers.ai/cloud-workspace.html), [SKILL.md](https://testers.ai/SKILL.md), [cloud-pricing.html](https://testers.ai/cloud-pricing.html).

1. **Input.** A website URL, an email to receive results, and optional notes. "Free sample · no credit card · report in ~15 min" (vendor claim). The SKILL.md says "usually 2–5 min" and that the cloud "runs 10 AI testers". Other copy says "Up to 30 expert AI testers on every report" and "21 AI agents in parallel · ~15 minutes · 5+ pages crawled · 10 report sections". The numbers are inconsistent across pages.
2. **Connection choice.** "Direct public", "Residential proxy (anti-bot)" ("pick Residential proxy if a bot-wall (Cloudflare / WAF) blocks automated visits"), "Tailscale (private)", "Egress tunnel", "HTTP / SOCKS proxy". The advanced settings add basic auth, cookie injection ("agents inject these before the first page load"), custom headers, a User-Agent override, a reverse proxy URL and a Tailscale auth key ("Cloud agents join your tailnet"). A tunnel agent is said to work with ngrok, Cloudflare Tunnel "or our native connector". These options are gated to the Starter plan and above.
3. **"AI Scan" (reconnaissance).** Shown stages: "Fetching & reading your site → Mapping features, pages & flows → Selecting the expert QA checks that fit → Drafting custom test cases for your app → Assembling your steering plan."
4. **Steering plan (human-in-the-loop before execution).** Nine controls (vendor UI mock):
   1. A **steering meter** showing live coverage and credit cost ("Guided 42% ≈ 6 / 20 credits · 3 features · 2 checks · 4 personas · 5 tests · 2 bots").
   2. A **steering prompt**, one instruction applied to every persona, check and bot (example: "Act like a first-time mobile shopper in a hurry. Prioritize checkout, never submit real payment details.").
   3. **Specs & docs** upload (test plans, PRDs, design files).
   4. **Features to test** toggles (Search, Sign-in, Checkout, Cart, Pricing).
   5. **Checks** (Security, Accessibility, Usability, Performance, …).
   6. **Personas** (add your own or generate a panel).
   7. **Test cases** ("10 AI-drafted for you, plus your own — permute any").
   8. **Exploratory bots** ("2 bots × 20 steps").
   9. **Context & connection** (logins, notes, network route).

   Tagline: "Nothing runs that you didn't choose."
5. **Execution.** Parallel agents run in the cloud. A live progress page is linked immediately (`/r/<id>` "renders live progress"). Each run has an intensity: **Standard** (1 credit/page: "Main + 2 sub-pages · personas · flows · WCAG · ~5 min") or **Deep** (3 credits/page: "+ Exploratory agent · VPAT WCAG · voice narration · ~12 min"). Scope knobs cover persona count, AI test flow count, auto-crawled sub-page count, basic WCAG or deep VPAT, and exploratory agent steps.
6. **Model.** The UI lists "LLM Engine: Gemini Flash (default) / Gemini Pro / GPT-4o / Claude 3.5 Sonnet" as locked options. The public example report JSON records `"provider": "gemini", "model": "gemini-3-flash-preview"` ([Starbucks report JSON](https://reports.testers.ai/r/609d2e2a-30a9-4739-bd6f-b361b1f510b8.json)). The chat UI has a mode selector: auto / balanced / precision ("Near-zero false positives") / recall / discovery / groundedness ("Zero hallucinations — fully grounded") (vendor claims).
7. **Output.** The report is emailed and published at `reports.testers.ai/r/<id>`, with exports `.json`, `.md` and `.fixes.txt` (see §4). Visibility is "public" by default (API field default) or private.
8. **Follow-up.** "Chat with my results" (an LLM chat over the report), user curation of issues (each issue can be marked "trash"), and **monitoring**: "Monitor a URL for changes · Daily / Hourly · A baseline is captured; an AI-classified diff is emailed to you when something meaningful changes."
9. **Programmatic access.** REST API (`POST /api/reports`, `GET /api/reports/:id?slim=1`, `GET /api/reports`, `POST /api/reports/:id/chat`), plus a `SKILL.md` that lets any chatbot (Claude, ChatGPT, Cursor) trigger a run ("jank https://bing.com").

**Bug verification in the cloud.** Nothing on the public pages describes re-execution or reproduction of findings before they are reported. Each issue carries an LLM-assigned `bug_confidence` (1–10), `bug_reasoning_why_a_bug` and `bug_reasoning_why_not_a_bug`, and issues are deduplicated across pages (`duplicateOf`, `duplicateGroupTitle`, `duplicatePages`, seen in the report JSON). The leaderboard page describes the benchmark harness, which gives each model "rendered HTML, browser console log, network transcript (with response bodies), and a screenshot", and says "No live browser" ([leaderboard](https://testers.ai/leaderboard.html)). **Hypothesis:** the cloud's static-check pass works the same way: an LLM judges captured artifacts, and the confidence is self-reported rather than earned by re-execution. The CSP example in §6 supports this.

### 2.2 Downloadable client (older line, still documented)
Source: [how.html](https://testers.ai/how.html), [how_it_works.html](https://testers.ai/how_it_works.html), [faq.html](https://testers.ai/faq.html).

- **Input:** a URL. "No! You are an expert at your app, testers.ai genreates and executs checks automatically" is the answer to "Can I import existing test definitions?" (sic, [FAQ](https://testers.ai/faq.html)).
- **CLI:**
  - `./testers gen-ai-tests <url> --app-name "Bing" --browser chrome --include-feature-tests` "generates hundreds of dynamic checks autonomously" (vendor claim).
  - `./testers test <url> --app-name … --max-tests 20` runs them.
  - Flags: `--custom-prompt "username is jason and password is 123456"` (login, focus, what not to do), `--team testers --activation-code XXXX` (unlocks the paid version), `--debug`.
  - Generated tests are stored in `/cache/<app_name>`.
- **12-step app workflow:**
  1. Launch the app.
  2. Set the path to the testers binary.
  3. Edit the **human expert tester profile** ("all ratings and comments will be recorded as coming from this human expert tester profile").
  4. Optionally set a **test manager prompt** (controls all AI testers).
  5. Click Start checks.
  6. Monitor workflows ("showing AI and human steps").
  7. Review the issues found by AI (the "Zero-Shot" phase).
  8. Review the generated test flows.
  9. Write exploratory testing notes (the "One-Shot" phase).
  10. Write test case notes for the next run.
  11. Generate the report.
  12. Share it as a single self-contained HTML file.
- **"4-shot testing flow"** (fully managed tier): Shot 1 initial generation and execution, Shot 2 analysis and refinement, Shot 3 targeted testing of identified issues, Shot 4 final validation and reporting ([how.html](https://testers.ai/how.html); [Medium](https://medium.com/@jarbon/the-4-shot-testing-flow-60ccf41f1533)).
- **Verification pipeline visible in the output files:**
  - `test_result_orig.json` holds "Original raw test results before AI review and double checking". `test_result.json` holds the processed result, with fields `was_false_positive`, `was_false_negative`, `likelihood_test_execution_error`, `likelihood_website_error` and `likelihood_website_doesnt_have_the_functionality_to_test`.
  - Issues go through `issues_deduped.json` ("deduped by the AI"), then `issues_dupes.json`, then `issues_reviewed.json` ("reviewed/triaged by the test manager agent").
  - In the public Kayak demo, 15 deduped issues were reduced to 6 reviewed issues, with 26 marked as dupes ([demo files](https://testers.ai/demo/output_dir/issues_reviewed.json)).
- **Privacy model** (vendor claims): runs locally; "No data is transmitted back to testers.ai servers"; Gemini by default, with options for your own keys, local LLMs or Azure; analytics is "A single call to Google Analytics", which can be disabled ([how_it_works](https://testers.ai/how_it_works.html), [FAQ](https://testers.ai/faq.html)).
- **Platforms:** Windows 11, macOS (Sequoia/Sonoma) and Ubuntu 24.04 binaries ([copilot page](https://testers.ai/copilot.html)). "It only tests web pages today but can still test mobile responsiveness" ([FAQ](https://testers.ai/faq.html)).
- **IDE mode:** `./testers jai` starts an MCP SSE server on `http://0.0.0.0:57537/sse`. You then prompt Copilot or Cursor: "Can you run my server locally… use the check tool on the running app and fix any bugs it returns" ([copilot](https://testers.ai/copilot.html), [cursor](https://testers.ai/cursor.html)).
- **Hypothesis:** the functional-test executor is built on the open-source *browser-use* library. The per-step `conversation.txt` contains the system prompt "You are a precise browser automation testing agent… Interactive Elements… index[:]<element_type>element_text</element_type>" and actions such as `click_element {index}` and `go_to_url`, which match browser-use's prompt and action format ([step conversation](https://testers.ai/demo/output_dir/ai_exec_results/Submit_empty_flight_search/steps/1/conversation.txt)). Not confirmed by the vendor.

### 2.3 CARBON (coding-agent harness)
Source: [CARBON home](https://testers.ai/), [docs](https://testers.ai/carbon/docs.html), [FREE-README](https://testers.ai/carbon/FREE-README.md), [Pro docs](https://testers.ai/carbon/docs-pro.html), [FAQ](https://testers.ai/carbon/faq.html), [article](https://testers.ai/carbon/article-carbon.html).

- **Input:** your project folder, or a URL, API, app, feature or requirements. If no target is clear, Jay asks for one. Install routes: Claude Code `/plugin` → Discover, the Codex marketplace, or `npx -y @testers-ai/carbon-mcp` for Cursor/MCP. Requires Node 22+, and Python 3.10+ for demo helpers.
- **Who executes:** "CARBON gives your coding agent risk-based testing instructions and a local evidence runtime. The agent inspects your authorized project, runs checks using its available browser, terminal or API tools, and records findings in a live report. CARBON's MCP server does not independently run the investigation or manufacture results." Model costs fall on the user's own agent subscription.
- **Loop:** "understand the product, assess the risks, inspect existing coverage, generate the next useful tests, exercise the application, investigate failures, and explain the confidence supported by the evidence" ([article](https://testers.ai/carbon/article-carbon.html)).
- **Verification discipline** (stated rules): "suspected issues are distinguished from demonstrated failures"; "Unknown and deferred checks remain distinct from passing checks"; "A generated test is not a passed test"; "If a dependency, credential, or environment is unavailable, that is an execution limit to report. It is not a passed test."; "'Fixed the test' must never mean deleting the assertion that caught the bug."
- **Budgets:** "The usual 20-minute/20-check planning default is adjustable."
- **Re-runs:** `/carbon-more` continues the deferred candidate pool. Pro `/carbon-auto` is a test-fix-retest loop that "stops at five cycles, 60 minutes, or two consecutive clean cycles" and reruns the original reproduction first ([article](https://testers.ai/carbon/article-carbon-auto.html)). Pro `/carbon-forever` runs continuous discovery and requires "two separate human confirmations" ([article](https://testers.ai/carbon/article-carbon-forever.html)).
- **Background checks:** "Jay quick checks" run through host hooks: a 2-minute delay, 3-minute runs, one worker, 3 runs and 10 reserved minutes per UTC day. They make no model calls by default, and "Source pattern matches are possible issues, not confirmed bugs" ([README](https://testers.ai/carbon/FREE-README.md)).

---

## 3. Feature inventory (everything found)

### 3.1 AI testers / personas
- **Cloud and SDK named testers.** The SDK lists 21 named testers, each a first name plus a specialty, and the cloud page shows the same faces ([SDK docs](https://testers.ai/sdk/docs.html)):
  - Sharon (Security), Marcus (OWASP), Alejandro (Accessibility), Hiroshi (WCAG), Mia (Usability), Tariq (Performance), Sophia (Content)
  - Richard (Forms), Fatima (Error UX), Mei (Search), Zara (News/Content), Yuki (Landing Pages)
  - Hassan (Checkout), Priya (Shopping Cart), Mateo (Pricing Pages)
  - Pete (Privacy/PII), Zanele (GDPR), Rajesh (Cookie Consent), Sundar (Legal Policy)
  - Jason (AI Code Review), Diego (AI Chatbot)
- **CARBON sub-agents.** The same set under role names, plus Compatibility, Localization ("bidirectional layout") and Data integrity, under "Jay, AI test manager" ("Modeled on Jason Arbon's approach to testing") ([docs](https://testers.ai/carbon/docs.html)). The 2026 README moved from human names and photos to "role-based names and new light/dark icon identities".
- **16 check types** (SDK enum): accessibility, security, privacy, performance, usability, content, forms, search, publishing, landing_page, checkout, cart, pricing, error_ux, ai_code, ai_chatbot ([SDK docs](https://testers.ai/sdk/docs.html)).
- **Custom testers:**
  - SDK `CustomTester(name, role, instructions, tags, checks)`. Example: a "Brand Police" tester enforcing hex colours and fonts.
  - Old client: "you can create custom testers or user personas" ([FAQ](https://testers.ai/faq.html)).
- **End-user persona feedback.** Generated personas (name, age, bio, interests, intended page actions) each rate the page:
  - Old client: overall/visual/design/usability/content/features/competitive/emotional/accessibility/NPS, plus "overall_competitive_apps" and "overall_lacking_aspects" ([demo panel feedback](https://testers.ai/demo/output_dir/panel_feedback_image.json)).
  - Cloud: usability, accessibility, content, visualDesign, trust, each with a first-person comment, specificPraise and specificIssues ([Starbucks JSON](https://reports.testers.ai/r/609d2e2a-30a9-4739-bd6f-b361b1f510b8.json)).
  - SDK: `analyze_personas(..., fail_below=5)` "auto-promote[s] ratings < 5 to issues".

### 3.2 Exploration and test generation
- **Exploratory bots** with a configurable count and step budget ("2 bots × 20 steps"); "Exploratory agent" in Deep intensity.
- **AI-generated test cases.** Old client areas are `edge, ai_unique, long_flow, interesting, basic, core_actions, search, forms` ([ai_tests.json](https://testers.ai/demo/output_dir/ai_tests.json)). Each test has test_case_id, name, description, validation_conditions, steps, priority_reason, if_fails_why_fix, probable_impact, probable_cause, route_to_engineer and expected_results.
- **Test-case permutation** "with a prompt"; custom test cases are added to the plan.
- **Feature-targeted test generation.** The old client generated nine tests just for the "Skip to main content" link on Kayak, five of which failed ([report.json](https://testers.ai/demo/output_dir/report.json)).
- **Claude Code plugin test case JSON** with actions `go_to_url, click_element, input_text, select_option, press_key, scroll, wait, wait_for_stable, verify_text, verify_url, verify_prompt (visual assertion), tap, screenshot, go_back/go_forward`. Element references use `data_testid`, `id` and `aria_label`. The page also mentions "record & replay" ([claude/](https://testers.ai/claude/)).
- **CARBON Pro:**
  - `/carbon-generate`: "planned CARBON tests from discovered widgets, standard flows, code contracts, recordings, and custom or learned flows".
  - `/carbon-tests`: create prompt-defined tests and "locally convert TestRail, Xray, and other legacy suites".
  - `/carbon-ai-upgrade`: add "sparse model-powered screenshot quality checkpoints" to existing tests ([Pro commands](https://testers.ai/carbon/command-reference-pro.html)).

### 3.3 Quality dimensions covered
- **Security.** CSP, outdated libraries, CSRF, and OWASP as a persona. CARBON Pro adds `/carbon-security` and `/carbon-security-review`. The old FAQ claims "731+ checks across security, performance, usability, accessibility, privacy, content quality, and design consistency" (vendor claim, [FAQ](https://testers.ai/faq.html)).
- **Accessibility.** Basic WCAG checks, or a "deep VPAT test" in Deep intensity. The cloud API returns `accessibility.grades` ([SKILL.md](https://testers.ai/SKILL.md)). CARBON `/carbon-accessibility` uses "source, keyboard, zoom, visual and dynamic browser evidence". The README adds: "Accessibility results are not a certification or legal opinion."
- **Performance.** Load time and request counts are tracked per run (`trends.json`). LLM-judged third-party script weight, fetchpriority, LCP/INP mentions. CARBON Pro adds `/carbon-performance`, `/carbon-load` and `/carbon-stress`. We did not see a lab Lighthouse/CWV measurement in the report JSON; in the examples, performance findings are LLM judgments of artifacts.
- **Privacy/GDPR/cookie consent.** Dedicated personas. Old client output includes `bugs_pri.json`.
- **Responsive/mobile web.** Each sub-page has screenshots at mobile 390×844, tablet 768×1024 and desktop 1366×900, with its own per-viewport issues and score (`subpages[].responsive`, `responsiveAnalysis`) ([Starbucks JSON](https://reports.testers.ai/r/609d2e2a-30a9-4739-bd6f-b361b1f510b8.json)). The old client used an iPhone 14 viewport screenshot.
- **Content.** Spelling, grammar, stale content, Open Graph/meta tags.
- **"Missing" bugs.** Things users or the business expect but are absent (`bugs_missing.json`).
- **Console and network/API bugs** (`bugs_console.json`, `bugs_api.json`).
- **i18n/RTL.** CARBON's Localization sub-agent covers "bidirectional layout". `/carbon-localization` and `/carbon-intl` are Pro commands, and the article example reads "review Spanish and Arabic checkout strings in context" ([article](https://testers.ai/carbon/article-carbon-localization.html)). We found no RTL-specific check in the cloud report output. The cloud UI language selector offers English, Spanish, Chinese and Hindi, with no Arabic ([cloud](https://testers.ai/cloud-workspace.html)).
- **Payments/checkout.** Checkout and Shopping cart personas exist. The steering example says "never submit real payment details". We found no public evidence of sandbox-payment execution in the cloud. CARBON's confidence article describes payment-timeout and double-charge investigation "in an authorized payment sandbox" as an illustration ([article](https://testers.ai/carbon/article-confidence.html)).
- **GEO / AI-search readiness** (`/carbon-geo`) and **agent readiness**, "Can an AI agent use your product?" (`/carbon-agentic`). Both are Pro ([articles](https://testers.ai/carbon/article-carbon-geo.html)).
- **AI chatbot testing** (`/carbon-chatbot`), **AI evals** (`/carbon-eval`, `/carbon-release`, `/carbon-incident`, …), and **formal verification** (`/proof`, Lean-backed, initially pure Boolean Python functions with at most 12 args; result states PROVED / COUNTEREXAMPLE / UNPROVED / STALE) ([proof docs](https://testers.ai/carbon/docs-proof.html)).
- **Fault injection** (`/carbon-failure`: "Create isolated copies, inject controlled faults…").
- **Native mobile/desktop.** The FAQ says "Soon!", and the web is the only target today ([FAQ](https://testers.ai/faq.html)). Exceptions: the Netflix Tetris demo drove a physical iPhone, and the iOS Safari extension exists.
- **API testing.** CARBON Pro `/carbon-api`. The cloud uses network traces for issue detection.

### 3.4 Reports, dashboards, history
- Report score 0–100, letter grade, issues, persona feedback, test flows, sub-pages, responsive and category baselines (§4).
- **Category benchmark:** "Quality Score 72 · -3 vs category avg · Category Rank #8 of 48 in SaaS · Competitor Avg 75" (UI mock). The real JSON has `baselines.category` (avg scores, avg issue count, top and bottom app with grade) and `rank.betterThanPct` ([Starbucks JSON](https://reports.testers.ai/r/609d2e2a-30a9-4739-bd6f-b361b1f510b8.json)). The site claims "354 Apps Tested" ([cloud](https://testers.ai/cloud-workspace.html)).
- **History and trends:**
  - Old client `trends.json` records "how things like number of bugs, performance and even what bugs have appeared, or disappeared over the past few builds" ([how_it_works](https://testers.ai/how_it_works.html)).
  - Cloud UI shows "History" and "Diff" panels.
  - CARBON Pro offers "Persistent screenshot maps, retained steering, build comparison and evidence trends".
- **CARBON report views** (Free 1.32.22): Release Brief, Evidence Lens ("page screenshots linked to checks, reproduction and fixes"), Journey Atlas ("recorded paths and step outcomes, without invented connections") and Live Investigation. Saved HTML keeps working after the runtime stops ([README](https://testers.ai/carbon/FREE-README.md)).
- **`/carbon-map`:** a product quality map of pages, screenshots, widgets and journeys. It separates functional risk from business risk with adjustable weighting, shows added/changed/missing surfaces between builds, and exports as an offline ZIP ([article](https://testers.ai/carbon/article-carbon-map.html)).
- **`/carbon-stats`** (Pro): "token/model usage, issues found and verified fixed, unit economics… optional user-baselined savings".
- **Video.** The old client wrote `replay.mp4` and per-test `videos/` ([how_it_works](https://testers.ai/how_it_works.html)). The cloud Deep tier adds "voice narration".

### 3.5 Integrations and exports
- **Cloud exports:** `/r/<id>.json`, `/r/<id>.md` and `/r/<id>.fixes.txt`. The Starbucks fixes file holds "45 fix-prompts total" ([fixes](https://reports.testers.ai/r/609d2e2a-30a9-4739-bd6f-b361b1f510b8.fixes.txt)).
- **Old client `convert.py`:** junit, xunit, nunit, xunitnet, trx, testng, allure-xml, mocha-junit, jest-junit, pytest-json, allure, mocha, jest, unittest, pytest, tap, csv, tsv and json ([how.html](https://testers.ai/how.html)). Outputs also include HTML, PDF, PNG and JSON per category.
- **Jira / Xray / TestRail:**
  - Cloud chat settings offer "Integrations Beta" to "auto-file bugs & tests". It "requires your org to allow CORS from this page; if filing fails, use the CSV exports" ([cloud](https://testers.ai/cloud-workspace.html)).
  - The SDK auto-logs to Jira (with a `TESTERSAI_JIRA_SEVERITIES=high,critical` filter), Xray, TestRail and Cypress Cloud ([SDK](https://testers.ai/sdk/docs.html)).
  - CARBON Pro `/carbon-integrations` offers "guarded synchronization".
  - The Standard Checks API accepts `outputFormat=jira`.
- **CI/CD:** the old client is CLI plus JSON. The SDK has framework sinks (pytest sections, JUnit XML, Playwright annotations, …) and a resilience model: capped retries, a hard deadline, 403 treated as terminal, and "Sink failures are swallowed". The cloud API mentions "CI webhooks". We found no GitHub App, GitHub Action or Slack integration documented.
- **Coding agents:** Claude Code, Codex, Cursor, Antigravity, Copilot (MCP), Windsurf (listed earlier), and the `SKILL.md` for any chatbot.
- **Bring your own LLM:** "I'm bringing my own LLM API key · 33% off · Enterprise only" (cloud). The chat lets users pick OpenAI, Anthropic or Gemini keys stored in the browser.
- **Self-hosting:** "Run CARBON Cloud in your own infrastructure" (custom quote), "run it in your own private cloud, inside your VPC" (vendor claims).

### 3.6 Scheduling, monitoring, collaboration
- **Monitoring:** daily or hourly URL monitors with AI-classified diff emails ([cloud](https://testers.ai/cloud-workspace.html)). The Pro cloud plan includes "weekly monitoring".
- **Collaboration:**
  - Shareable public report links.
  - Single-file HTML report (old client).
  - Issue "trash" curation, plus a "Curate this report" section in the HTML report.
  - A human-tester profile so ratings are attributed to a person (old client).
  - Role-tailored chat (Developer, Automation, Manual, Exec).
  - A team presentation deck and presenter guide for internal selling ([docs](https://testers.ai/carbon/docs.html)).
- **Human escalation:** "Have AI Experts Test This for Me" routes to IcebergQA.

### 3.7 APIs
- **Test Reports API** (`https://reports.testers.ai`):
  - Headers `X-Api-Key: jk_…` and `X-Account: email`.
  - Demo mode: 1 report/day and 1 URL. API key: 25 reports/day and 25 URLs per request.
  - "reports are kept indefinitely · screenshots retained 90 days" ([cloud](https://testers.ai/cloud-workspace.html)).
  - Request body: `urls[]`, `visibility`, `intensity`, `subpages{enabled,count}`, `personas{enabled,count}`, `flows{enabled,count}`, `label`.
  - Status lifecycle: queued → running → done | failed (plus "blocked" in the code samples).
- **TAI LLM API:** OpenAI-compatible at `api.testers.ai/v1` (also shown as `model.testers.ai`). Model `tai-1` is an "Ensemble model. Highest precision and recall on QA tasks" (vendor claim).
- **Standard Checks API:** Google Cloud Functions endpoint `us-central1-taiser-476406.cloudfunctions.net/main/api/test`. Takes a screenshot, `testers=auto|sharon,alejandro,…`, `aiProvider`, BYO `apiKey` and `customInstructions` ([api.html](https://testers.ai/api.html)).
- **SDK endpoints:** `analyze_screenshot`, `analyze_console`, `analyze_network`, `analyze_page_text`, `analyze_personas` ([SDK](https://testers.ai/sdk/docs.html)).

### 3.8 Benchmark marketing
- **"AI Bug-Finder Leaderboard"** ([leaderboard](https://testers.ai/leaderboard.html), updated 2026-05-01). It compares 16 models across six metrics (Overall, F0.5, Discovery F0.5, Precision, Recall, Groundedness).
- **Method:** the cohort is **3 AI-generated web pages** with seeded bugs. Models receive static artifacts only ("No live browser"), and an LLM-as-judge scores them.
- **Result:** testers.ai claims #1 Overall at 84.6%, ahead of gemini-3.1-pro at 82.8% (vendor claim). testers.ai exposes the trade-off as five `optimize_for` modes.
- **Our assessment:** a three-page, self-run, self-judged benchmark is weak evidence. The page itself discusses the uncertainty at length, which is honest.

### 3.9 Other surfaces
- **"Exploratory" iOS/iPad Safari extension.** Per a search-result snippet of the App Store listing: free, "AI Exploratory Testing Agents", eight exploration styles (Happy Path, Negative, Adversarial, Destructive, …), and reports with "severity, reproduction steps, screenshots, expected versus actual behavior, and AI-generated fix suggestions". The listing URL ([apps.apple.com](https://apps.apple.com/us/app/exploratory/id6761441897)) returned **404** on 2026-10-29. Unverified beyond the snippet.
- **CARBON for Games:**
  - The AI learns the game, plans by persona (first timer, casual, high scorer, speedrunner, rule breaker, edge-case explorer) and drives a physical iPhone controller paired with Netflix Tetris.
  - Recorded figures: "median model inference was 1.77 milliseconds", "median placement time was 4.56 seconds", "1,260 points and six lines cleared" ([games](https://testers.ai/ai-test-netflix-games.html)).
  - The page states it is an independent demonstration, not affiliated with or endorsed by Netflix.

---

## 4. Report and output format in detail

### 4.1 Cloud report (2026), from the public example reports
Sources: [Starbucks .md](https://reports.testers.ai/r/609d2e2a-30a9-4739-bd6f-b361b1f510b8.md), [Starbucks .json](https://reports.testers.ai/r/609d2e2a-30a9-4739-bd6f-b361b1f510b8.json), [Bing .md](https://reports.testers.ai/r/988ad8ae-e170-4895-84f4-8a7f8f8a247a.md), [fixes.txt](https://reports.testers.ai/r/609d2e2a-30a9-4739-bd6f-b361b1f510b8.fixes.txt). Both reports were generated 2026-04-28 with label `testers-ai-demo-batch`.

**Run summary (top of report):** Report ID, URL, label, status, **Score 74/100**, generated time, "Issues found: 15", then a one-paragraph narrative summary. Next come **Category baselines**: category "Coffee & Cafés", 7 apps, average persona score, average normalized score 70.6, average issue count 19.1, top app (Blue Bottle Coffee, 79, grade B), bottom app (Dutch Bros, 63, D+), "You: 74, grade C+, betterThanPct 71", a "jank score" of 26, and an AI-written comparison paragraph.

**Issue (one block per bug), as rendered in Markdown:**
```
### 5. Low contrast on 'GOOD AFTERNOON' text overlay  ·  severity: low  ·  P7  ·  confidence 8/10
*Type:* visual, accessibility
<why it is a bug>
> **Why it might not be a bug:** <counter-argument>
**Prompt to fix** (paste this into Claude / Cursor / your AI agent):
    <self-contained fix prompt>
- **Where:** <url>
- **Suggested fix:** ...
- **Route to:** designer | frontend engineer | security engineer | ...
- **Console:** <captured console line>    (when relevant)
- **Network:** <request URL>              (when relevant)
```
JSON issue fields: `bug_title, bug_type[], bug_priority (1–10), bug_confidence (1–10), bug_reasoning_why_a_bug, bug_reasoning_why_not_a_bug, bug_why_fix, suggested_fix, prompt_to_fix_this_issue, what_type_of_engineer_to_route_issue_to, possibly_relevant_page_console_text, possibly_relevant_network_call, possibly_relevant_page_text, possibly_relevant_page_elements, tester, byline, interestingness, duplicateOf, duplicateGroupTitle, duplicatePages`.

**Other sections:**
- **personaFeedback:** 4 personas, each with `persona{name, role, description, background, concerns[]}`, `ratings{usability, accessibility, content, visualDesign, trust}`, `overallRating`, a first-person `comments`, `categoryComments`, `specificPraise[]` and `specificIssues[]`, plus an overall average.
- **testFlows:** 7 flows on the main page, each with `title, goal, passed` and `steps[]`. Each step has `{action{type: click|verify, text}, description, thinking, detail ("clicked 'Agree'"), ms, status, screenshot URL}`. Example flow: "Accept Cookie Consent", 2 steps, passed.
- **subpages[]:** AI-chosen sub-pages, each with a `reason` (for example "complex product catalog…"). Each has its own `analysis{score, summary, issues[]}`, testFlows, `counts{issues, console, requests}`, desktop/tablet/mobile screenshots and `responsiveAnalysis{mobile, tablet}` with a per-viewport score and issues. Across the main page, sub-pages and viewports the Starbucks report carries 79 issues in total.
- **feedback[]:** user curation, for example `{issueId, kind: "trash", value: true}`.
- **fixes.txt:** every fix prompt as a numbered, self-contained block `--- N of 45 [P9] --- # title # Page # Origin` for a coding agent.

### 4.2 Old client report (2025)
Source: [how_it_works](https://testers.ai/how_it_works.html), demo output files (Kayak homepage, 2025-06-04).
- **`summary.json`:** `letter_grade` ("B-"), one-sentence, two-sentence, one-paragraph and multi-paragraph overviews, a category-aware quality-attribute summary ("Based on the Travel category, where 'Satisfaction', 'Performance', and 'Pricing' are key…"), `very_specific_issues_to_fix_to_improve_quality_in_priority_order[]`, `best_aspects`, `worst_aspects` and `suggestions[]` ([summary.json](https://testers.ai/demo/output_dir/summary.json)).
- **Reviewed issue** adds `priority`, `priority_reasoning`, `confidence_real_bug` and `confidence_reasoning` to the schema in §4.1, plus a tester name and avatar ("Alejandro, Accessibility Tester").
- **Functional test artifacts:** per test, `test_info.json`, `test_result.json` and `ai_test_issues.json`. Per step, `raw.png`, `processed.png` (annotated), `conversation.txt` (agent thoughts) and `test_agent_reasoning.json`.
- **Report renditions:** HTML (inline images), PDF, full PNG, `replay.mp4` and per-category bug JSON files. White-label fields exist in `report.json` (`brand_name`, `brand_icon`, `brand_url`, `brand_report_headline`, `target_name`, `target_icon_url`).

### 4.3 CARBON report
Local HTML/JSON under `.carbon/free/`, served on `127.0.0.1` with random access tokens. "Reports include all recorded findings, executed checks, blockers, persona evidence and scope-qualified confidence." The confidence score is "an evidence-qualified assessment of the tested scope… It is not a defect-free percentage", reported per dimension (functionality, security and privacy, accessibility, performance, reliability, usability, data integrity, operational readiness). "An untested area does not inherit confidence from a different area that passed." ([article](https://testers.ai/carbon/article-carbon.html)).

---

## 5. Pricing and plans (as published on 2026-10-29; inconsistent across pages)

| Offering | Price | Source |
|---|---|---|
| **Cloud, plan picker in the workspace UI** | Free $0 (1 run) · Starter $29/mo · Pro $79/mo (100 credits ≈ 100 pages or ~33 deep) · Team $249/mo (300 credits) | [cloud-workspace](https://testers.ai/cloud-workspace.html) |
| **Cloud, "report unlock" panel on the same page** | Standard $29/mo ("Full report unlocked, bugs across 7 categories, persona feedback") · Pro $99/mo ("Category benchmarks, competitive intelligence") · Enterprise custom ("Human expert review… Pre-production & on-premise") | [cloud-workspace](https://testers.ai/cloud-workspace.html) |
| **"CARBON Cloud" plans page** | Free sample $0 · Project $99/mo · Team $299/mo · On-Premise custom · guided 30-day pilot $299 one-time. Plans are "activated by agreement". "Testing specialties such as accessibility, privacy, and security are not premium unlocks." | [cloud-pricing](https://testers.ai/cloud-pricing.html) |
| Credits | "1 credit = 1 page at standard depth · a deep VPAT-grade page is 3" | [cloud-workspace](https://testers.ai/cloud-workspace.html) |
| BYO LLM key | "33% off · Enterprise only" | [cloud-workspace](https://testers.ai/cloud-workspace.html) |
| Promo (TAI page) | "50% OFF Starter & Pro plans · through July 7 (or first 100 sign-ups)" | [tai.html](https://testers.ai/tai.html) |
| **CARBON harness** | Free (MIT) · Pro $49/mo · Team $95/dev/mo (min 5) · Enterprise $195/dev/mo (min 5), "Prices checked October 22, 2026" | [CARBON pricing](https://testers.ai/carbon/pricing.html) |
| **Old downloadable client** | "Basic pricing starts at $1,000 per app per month" | [FAQ](https://testers.ai/faq.html) |
| IcebergQA services / 30-day sprint | Not published | [icebergqa.com](https://icebergqa.com) |
| API quotas | Demo 1 report/day per email; API key 25 reports/day | [SKILL.md](https://testers.ai/SKILL.md), [cloud](https://testers.ai/cloud-workspace.html) |

---

## 6. Weaknesses, complaints and limits

### 6.1 Verified false positives in the vendor's own showcase outputs (primary evidence)
1. **Their own audit scripts are reported as the customer's bugs, at top priority.**
   - Starbucks #1 "Keyboard navigation test script failure · P9 · confidence 10/10". The console line is `TypeError … at cssPath`, and the fix prompt says "Review the 'cssPath' function in the accessibility utility scripts".
   - Starbucks #2 "Structure test script failure on SVG elements · P7 · confidence 9/10" (`at runStructureTests`).
   - Bing #2 "Keyboard Accessibility Test Failure · P8 · confidence 9/10" ("Error running keyboard test: TypeError: className.includes is not a function").
   - The Bing summary itself blames "failed internal audit scripts".
   - **Our assessment:** these are testers.ai's injected test scripts crashing, not Starbucks or Bing code. The same "keyboard test"/"structure test" crashes appear on two unrelated sites ([Starbucks .md](https://reports.testers.ai/r/609d2e2a-30a9-4739-bd6f-b361b1f510b8.md), [Bing .md](https://reports.testers.ai/r/988ad8ae-e170-4895-84f4-8a7f8f8a247a.md)).
2. **Probably tool-induced GPU noise, duplicated.** Five near-identical issues ("GPU Stall and WebGL Performance Issues", "WebGL GPU stall due to ReadPixels", …) at confidence 8–9 in the Starbucks JSON. **Hypothesis:** "GPU stall due to ReadPixels" comes from the headless browser's screenshot capture, not from the site. Either way, dedup did not merge them.
3. **Date hallucination that passed the "test manager" review.**
   - Old-client Kayak demo issue: "Travel deal dates are in the past", confidence 9. The reasoning was "displays deals with start and end dates in July 2024. The current date is June 4, 2025."
   - The captured page text shows only "Thu 7/3 … Sat 7/19 … Wed 7/9 … Sat 7/26 … Wed 7/2", with no year.
   - Those weekdays match July **2025**, not 2024 (verified with Python `datetime`: 2025-07-03 is a Thursday; 2024-07-03 was a Wednesday). The deals were in the future, so the bug is false.
   - Sources: [issues_reviewed.json](https://testers.ai/demo/output_dir/issues_reviewed.json), [page_data.json](https://testers.ai/demo/output_dir/page_data.json).
4. **Header-blind security finding.** Starbucks #9 "Missing Content Security Policy (CSP) · P8 · confidence 9/10" says "There is no CSP meta tag or header visible in the provided artifacts". Its own "why it might not be a bug" field reads "It might be set via HTTP headers which are not visible in the HTML snippet." The tool flagged it anyway instead of checking the response headers.
5. **Opinion presented as defects.** "Negative News Sentiment Bias" (Bing), "Non-standard spelling of 'Nondairy'" (Starbucks, which the tool itself says "may be a deliberate brand choice"), "Redundant meta description tags", "High density of footer links".
6. **Contradictory severity fields.** "Critical JavaScript Reference Errors · severity: low · P10" (Bing), "Keyboard navigation … severity: low · P9" (Starbucks).
7. **Broken export rendering.** The Markdown export prints `Category: **[object Object]**` and `### [object Object]` for every persona in both public example reports.
8. **Mismatched data in the old demo.** The Kayak report's `custom_panel_feedback_image_0.json` is persona feedback about a banking AI website, not Kayak ([file](https://testers.ai/demo/output_dir/custom_panel_feedback_image_0.json)). `report.json` leaks absolute local paths (`/Users/jasonarbon/Desktop/ATAPI/t3/...`). Persona scores differ between files (overall 9 in `panel_feedback_image.json` vs 4.5 in `report.json`).
9. **A "High" severity issue on a passing test.** "Submit Empty Flight Search" passed, yet it emitted a "High" severity issue complaining that an error message appears when fields are empty, which is the expected behaviour ([ai_test_issues.json](https://testers.ai/demo/output_dir/ai_exec_results/Submit_empty_flight_search/ai_test_issues.json)).

### 6.2 Third-party criticism
- **Forte Group** (QA consultancy, 2025-08-06, Ricardo Staudt; [article](https://www.fortegrp.com/insights/what-is-agentic-testing-a-deep-dive-into-testers-ai-and-ai-testing-assistants)):
  - "it doesn't go deep … a surface-level scan"
  - agents "don't execute complex user flows such as login or checkout"
  - reports are static, with no customization of prioritization or format
  - no human-in-the-loop during runs
  - output can't become reusable test assets
  - "No API or plug-ins" for Jira or CI
  - Note that this reviewed the 2025 CLI. The 2026 cloud added steering, an API and integration betas.
- **HN (2024):**
  - Users noted the old ToS line: "Individuals with the last name 'Bach' or 'Bolton' are prohibited from using, referencing, or commenting on this website" ([HN](https://news.ycombinator.com/item?id=41927669)). Bach and Bolton are the founders of the Rapid Software Testing school ([HN reply](https://news.ycombinator.com/item?id=41932195)).
  - The clause is absent from the current terms (May 2026, checked by grep).
  - Context: there is a public feud with parts of the testing community, for example DevelopSense's response to Arbon's "Testing: Bolt-on AI" ([developsense](https://developsense.com/blog/2023/08/response-to-testing-bolt-on-ai)).
- **Product Hunt** (2025, "AI Testing Agents for Cursor (via MCP)"): 6 upvotes, 7 comments, "No reviews yet". The comments are friendly; one suggests onboarding friction ("Most folks are up and running in about 7 minutes") ([PH](https://www.producthunt.com/posts/testers-ai)).
- **G2/GetApp/Software Advice:** listings exist with 0 user reviews ([GetApp UK](https://www.getapp.co.uk/software/2260605/testers-ai), [Software Advice AU](https://www.softwareadvice.com.au/software/658814/Testers-ai), per search results; the G2 seller page returned 403 to our fetch).
- **Reddit / YouTube:** no threads or reviews found in our searches.

### 6.3 Structural limits (from vendor docs)
- **Web only.** Native mobile and desktop are "Soon!" ([FAQ](https://testers.ai/faq.html)).
- **Brand and pricing sprawl:** testers.ai, CARBON (Free/Light/Lite/Pro/Studio/Cloud), Jay, jank.ai, coTestPilot (redirects to jank.ai), checkie.ai (redirects to testers.ai), TAI, IcebergQA. There are at least five different price tables. Copy is inconsistent: "10 AI testers" vs "21 agents" vs "30 agents"; "2–5 min" vs "~15 min"; "reports kept indefinitely" vs "free-tier reports may be retained for up to 90 days" ([Terms](https://testers.ai/terms)).
- **Privacy:**
  - Reports are public by default (`visibility` default `public`).
  - The public example report JSON includes the submitter field `account` (an email address).
  - Optional chat logging to "our private Google Sheet". Lead forms also go to a Google Sheet.
  - CARBON command analytics is "enabled by default" in the Claude editions (Fathom) per the README, while the website says measurement is "Off by default on these pages". Both are true, but they read as contradictory.
- **CARBON depends on the host agent.** "CARBON doesn't supply cloud VMs"; findings are "not guaranteed"; quality varies by host and model ("Will a test behave identically in every client? Do not assume so", [FAQ](https://testers.ai/carbon/faq.html)).
- **Traction:**
  - `jarbon/carbon-free` on GitHub: 2 stars, created 2026-09-29 (GitHub API).
  - `@testers-ai/carbon-mcp`: 297 downloads 2026-09-28 → 2026-10-27 (npm API).
  - `coTestPilot` repo: 62 stars.
- **Older surfaces look stale:**
  - The Copilot/Cursor pages point to 0.9.9 binaries.
  - The SDK is not on PyPI or npm.
  - The App Store link returns 404.
- **No GitHub Action, Slack integration or PR-comment bot** is documented. Integrations with Jira, TestRail and Xray are "Beta", browser-side, and CORS-dependent.

---

## 7. What is genuinely great, and what Proov should build (concrete specs)

Ranked by how much each would strengthen Proov's "verified bugs + go-live verdict" position.

1. **A paste-ready fix prompt on every verified bug, plus a bundled prompt file.**
   - Add `fix_prompt` (self-contained: page URL, selector, observed vs expected, evidence refs, constraints such as "do not remove the assertion") to each finding.
   - Expose `GET /r/<id>/fixes.txt`: numbered `--- N of M [P#] ---` blocks with title, page and origin, sorted by priority.
   - Add a "Copy all fixes for Claude Code/Cursor" button.
   - Testers.ai ships this in every report (§4.1). For Proov it is cheap and directly increases the value of each bug. Because Proov only emits verified bugs, the prompts are safer to auto-apply.

2. **A steered plan before the run, with a live cost meter.**
   - After a 30–60 s recon (crawl and feature map), show a plan screen with these toggles:
     - features and flows detected
     - check families (a11y, perf, security headers, RTL, payments, …)
     - persona count
     - AI-drafted test cases (editable, with "permute with a prompt")
     - exploratory agents × step budget
     - one global steering prompt
     - spec/PRD upload
     - credentials and connection
   - A meter recomputes estimated pages, credits, minutes and coverage on every toggle.
   - Persist the plan so re-runs reuse it.
   - Testers.ai §2.1 step 4.

3. **Step-level flow evidence with a three-way failure triage.**
   - For every executed flow step, store the raw screenshot, an annotated screenshot (bounding box on the acted element), the action, the agent's reasoning, the duration and the status.
   - For every failed check, compute and display `p_tool_error`, `p_site_bug` and `p_feature_absent`, as testers.ai does with `likelihood_test_execution_error / likelihood_website_error / likelihood_website_doesnt_have_the_functionality_to_test`.
   - Proov should **gate publication** on a re-execution: a bug ships only if it reproduces in a fresh browser context and `p_site_bug` stays dominant.
   - This turns testers.ai's self-reported confidence into an actual verification step.

4. **An adversarial "why this might not be a bug" field and a reviewer pass, backed by evidence rather than vibes.**
   - Keep `reasoning_why_bug` and `reasoning_why_not_bug` on every candidate.
   - Add a reviewer agent that must cite a concrete artifact (header dump, DOM node, HAR entry, screenshot crop) to keep a finding.
   - Auto-drop any candidate whose why-not argument names unobserved evidence (for example "may be set in HTTP headers") until Proov fetches that evidence. That rule would have killed testers.ai's CSP false positive.

5. **Evidence-qualified confidence per dimension, with explicit coverage gaps, feeding the go-live verdict.**
   - Report a confidence per dimension (functional, security, a11y, perf, RTL/i18n, payments, responsive).
   - Each dimension lists what was executed, what was blocked or deferred, and why.
   - "Untested" never counts as "passed", and an untested dimension cannot inherit confidence from a tested one.
   - The verdict (Go / Go-with-risks / No-go) cites the gating findings and the gaps. This is CARBON's best idea (§4.3) and it maps directly onto Proov's verdict.

6. **Category peer benchmarking.**
   - Keep a corpus of scanned public sites, classified by vertical (for MENA, for example Gulf e-commerce, restaurants, banks, gov services).
   - Show score vs category average, rank ("better than 71% of 7 coffee sites"), top and bottom app, and per-dimension averages, plus one AI paragraph explaining the gap.
   - Run it only on public URLs, with consent (CARBON Pro requires "approval to send the public target URL").
   - Strong sales hook for founders and executives. Testers.ai gates it behind a $99 tier.

7. **Monitoring with a baseline diff and cross-run trends.**
   - Daily or hourly re-runs of a reduced plan against a stored baseline.
   - A diff classifier labels changes as new bug, fixed bug, visual change, content change or perf regression, and emails only meaningful ones.
   - Trends chart: bug count, load time, requests, console errors, and which bugs appeared or disappeared per run (testers.ai `trends.json`).
   - Pairs naturally with a "still go-live safe?" badge.

8. **Private and staging access options.**
   - Basic auth, cookie-string injection before first load, custom headers, a User-Agent override, an HTTP/SOCKS proxy, a residential proxy for WAF/Cloudflare bot walls, a Tailscale auth key, and an egress tunnel (Cloudflare Tunnel/ngrok).
   - Credentials are entered on the plan step, never in the URL form, and stored encrypted with per-run scope.
   - Gating these to paid tiers is a reasonable monetization lever.

9. **An API, a SKILL.md and MCP so coding agents can trigger runs and consume fixes.**
   - API:
     - `POST /api/runs {urls[], intensity, subpages, personas, flows, visibility}` returns ids.
     - `GET /api/runs/:id?slim=1` returns a progress payload under 5 KB, with stage and percent.
     - Full JSON/MD/fixes exports.
     - `POST /api/runs/:id/chat` answers questions over a compact report summary.
   - Publish a `SKILL.md` that any agent can load ("proov https://site.com").
   - Add JUnit XML/CSV exports for CI.
   - Add severity-filtered Jira filing done **server-side**. Testers.ai's browser-side, CORS-dependent filing is a weakness to avoid.

10. **Per-viewport responsive analysis with its own score.** For each tested page, capture mobile 390×844, tablet 768×1024 and desktop 1366×900 (plus an RTL variant for Arabic pages). Run viewport-specific checks: overflow, tap-target size, overlay coverage percentage (for example a cookie banner covering ≥40% of the viewport), clipped text and mirrored icons. Give each viewport a score and issue list in the report.

Also worth copying (lower priority):
- **Report chat** ("ask about this report") with a role-tailored tone (developer vs executive).
- **Issue curation feedback** (thumbs/trash per issue) that feeds a per-site suppression list for future runs.
- **A precision/recall "mode" knob** for power users, plus a public, reproducible benchmark. Proov can beat testers.ai's three-page cohort by using a larger set of real staged sites with seeded bugs, including RTL and payment flows.
- **A live run view** (Live Investigation: current check, its purpose, recent activity) and a single-file shareable HTML report that works offline.
- **A test-fix-retest loop with explicit stop conditions** (testers.ai: at most 5 cycles or 60 min, stopping after 2 consecutive clean cycles). On re-check, rerun the original reproduction first and never weaken assertions.
- **Simulated persona feedback**, clearly labelled as simulated and never mixed into the verified-bug list.

### Lessons from their failures (build these guards into Proov)
- **Instrumentation-noise filter.** Tag every script Proov injects (unique source URL or `//# sourceURL=proov-*`) and drop console errors whose stack frames come from Proov code. Keep a denylist of known headless and screenshot artifacts (for example "GPU stall due to ReadPixels") and cluster near-duplicates before review.
- **Date and locale grounding.** Pass the run date and the page's locale/timezone to every judge. Infer the year from weekday plus date when the page omits it. Hijri dates and Arabic-Indic numerals are relevant for MENA.
- **Check, don't infer.** Fetch response headers, TLS and cookies directly (Proov already does security headers). Never let an LLM assert the absence of something that was not captured.
- **One severity model.** A single severity derived from impact × likelihood, with no separate priority that can contradict it.
- **Golden tests for exporters.** Render JSON, MD and fixes snapshots in CI so that `[object Object]` cannot ship.
- **Private by default.** Make public reports opt-in and keep the submitter's email out of public JSON.

---

## 8. Sources fetched (primary)
- testers.ai pages: [/](https://testers.ai/), [how.html](https://testers.ai/how.html), [how_it_works.html](https://testers.ai/how_it_works.html), [faq.html](https://testers.ai/faq.html), [copilot.html](https://testers.ai/copilot.html), [cursor.html](https://testers.ai/cursor.html), [sdk/docs.html](https://testers.ai/sdk/docs.html), [api.html](https://testers.ai/api.html), [claude/](https://testers.ai/claude/), [cloud-workspace.html](https://testers.ai/cloud-workspace.html), [cloud-pricing.html](https://testers.ai/cloud-pricing.html), [leaderboard.html](https://testers.ai/leaderboard.html), [tai.html](https://testers.ai/tai.html), [SKILL.md](https://testers.ai/SKILL.md), [llms.txt](https://testers.ai/llms.txt), [terms](https://testers.ai/terms), [ai-test-netflix-games.html](https://testers.ai/ai-test-netflix-games.html)
- CARBON: [docs](https://testers.ai/carbon/docs.html), [docs-pro](https://testers.ai/carbon/docs-pro.html), [docs-proof](https://testers.ai/carbon/docs-proof.html), [command-reference](https://testers.ai/carbon/command-reference.html), [command-reference-pro](https://testers.ai/carbon/command-reference-pro.html), [pricing](https://testers.ai/carbon/pricing.html), [faq](https://testers.ai/carbon/faq.html), [FREE-README.md](https://testers.ai/carbon/FREE-README.md), [articles](https://testers.ai/carbon/articles.html) (main, auto, forever, map, personas, localization, geo, agentic, confidence)
- Demo artifacts: [old-client demo output dir](https://testers.ai/demo/output_dir/report.json) (summary, trends, issues_*, panel feedback, ai_tests, ai_exec_results); cloud example reports [Starbucks](https://reports.testers.ai/r/609d2e2a-30a9-4739-bd6f-b361b1f510b8) and [Bing](https://reports.testers.ai/r/988ad8ae-e170-4895-84f4-8a7f8f8a247a) (.json/.md/.fixes.txt)
- Third party: [Forte Group review](https://www.fortegrp.com/insights/what-is-agentic-testing-a-deep-dive-into-testers-ai-and-ai-testing-assistants), [Product Hunt](https://www.producthunt.com/posts/testers-ai), [HN thread](https://news.ycombinator.com/item?id=41927313), [Glama MCP listing](https://glama.ai/mcp/servers/jarbon/carbon-free), [TestIstanbul bio](https://testistanbul.org/?p=10896), [GitHub jarbon](https://github.com/jarbon), [npm @testers-ai/carbon-mcp](https://www.npmjs.com/package/@testers-ai/carbon-mcp), [icebergqa.com](https://icebergqa.com), [jank.ai](https://jank.ai)
- Not reachable: G2 seller page (403), the App Store "Exploratory" listing (404), the DZone interview (403), the Medium "first AI testing team" post (403).
