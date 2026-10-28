# Competitor research: QA.tech

Researched 2026-10-29. Read-only research: no account was created, no form was submitted and nobody was contacted.

**How to read this file**
- **[Docs]**: stated in QA.tech's public documentation at docs.qa.tech. That is QA.tech describing its own product. It is the most detailed source and usually the most precise one, but it is still vendor material.
- **[Vendor claim]**: marketing copy, case studies, the changelog or the blog on qa.tech. Treat it as a claim.
- **[Third-party]**: written by someone else (review sites, HN, Product Hunt).
- **[Competitor-written]**: written by a rival vendor, so it is biased against QA.tech.
- **Hypothesis:**: my own inference. It is not verified.

Method: I downloaded all 170 pages listed in [docs.qa.tech/llms.txt](https://docs.qa.tech/llms.txt) as markdown and read the relevant ones in full. I also read the qa.tech marketing pages, the pricing page and its Wayback Machine history, the changelog, the blog, the HN threads (through the Algolia API) and the Product Hunt reviews. G2 and The CTO Club returned 403 to automated fetches, so for those two I only have search-result snippets.

---

## 0. Summary

QA.tech is a Stockholm company that runs cloud AI agents to test web apps (and native iOS/Android and HTTP APIs) from **plain-English goals**. Their current pitch is **"the verification layer for the AI software factory"**: an agent reviews every pull request on its preview deployment, picks or creates the relevant tests, runs them and posts a verdict ([homepage](https://qa.tech)). The parts worth studying are the **evaluation stack**: a per-run Assessment Agent that produces a structured verdict with a confidence score, and a regression review agent that sorts every failure into bug, flake, outdated test or setup problem, reruns tests to check its own hypotheses and writes one verdict. Their gaps relative to Proov: no instant URL-in audit (onboarding goes through setup and a POC), no performance or security testing, a capped axe-core accessibility check without colour contrast, a Chromium-only browser, nothing on RTL or Arabic, and pricing that has been hidden behind "Talk to us" since mid-2026 (it was $499–$2,499/mo before that). Note that they now sell a sales-led **"Product Quality Audit"** with a letter grade and critical/major/minor counts ([product-quality-audit](https://qa.tech/product-quality-audit)), which overlaps directly with Proov's offer.

---

## 1. What the product is and who it is for

### Company
- Stockholm, Sweden. Leadership listed as Daniel Mauno Pettersson (CEO/CTO), Vilhelm von Ehrenheim (CAIO) and Patrick Lef (CPO) ([about-us](https://qa.tech/about-us)).
- Funding: the about page says "Backed by $5 million in funding" [Vendor claim] ([about-us](https://qa.tech/about-us)). The homepage says "Backed by Vercel Ventures & byFounders" [Vendor claim] ([homepage](https://qa.tech)). Press coverage reports a $1M pre-seed led by byFounders in 2023 and a €3M seed led by PROfounders in 2024 [Third-party] ([ArcticStartup](https://arcticstartup.com/qa-tech-raises-e3-million-seed), [Silicon Canals](https://siliconcanals.com/qa-tech-secures-3m/)). I found no public announcement of a Vercel Ventures round.
- Timeline: Show HN in Nov 2024 ("End-to-End Testing in Natural Language", 9 points) ([HN 42117902](https://news.ycombinator.com/item?id=42117902)). "QA.tech 1.0" launched Oct 8 2025 ([blog](https://qa.tech/blog/qa-tech-1-0--a-new-way-of-ai-testing-for-developers)). Mobile testing early access came in Feb 2026, the CLI went GA in Apr 2026, and Coverage went GA in Apr 2026 ([changelog index in sitemap](https://qa.tech/changelog)).
- Compliance: SOC 2 Type 2 [Vendor claim] ([pricing](https://qa.tech/pricing)). They state that customer data is "never used to train models" [Vendor claim] ([homepage](https://qa.tech)).
- Customer logos on the homepage [Vendor claim]: Synthesia, Pricer, Upsales, Sambla Group, Nordea, Lovable, Lifted, Dotdigital, CVC, AstraZeneca, Airpelago, AdminPulse (taken from the image alt text on [qa.tech](https://qa.tech)). Published case studies: Upsales, Pricer, Airpelago, JOIN, Smartlinx, 4C Strategies, Bizbrains, Crystal Intelligence ([case studies](https://qa.tech/case-studies)).

### Positioning and audience
- Headline: "Coding got faster. Review didn't. QA.tech is the verification layer for the AI software factory: it maps your app, analyzes the blast radius of changes, and verifies affected user journeys." [Vendor claim] ([homepage](https://qa.tech))
- Personas on the homepage: **QA teams** ("Become chief of quality. Teach the agent user journeys and rules"), **Engineers** ("every PR reviewed by an agent that knows your app"), **CTOs** and **DevOps** ("Triggered by CI, queried by agents over MCP") ([homepage](https://qa.tech)).
- The ideal customer is an engineering team that ships often, has **staging or preview environments**, uses GitHub/GitLab, and wants pre-merge verification. The POC checklist assumes staging, dedicated test accounts, IP allowlisting and seeded data ([POC checklist](https://docs.qa.tech/getting-started/poc-setup-checklist)). This is a developer-workflow tool. It is not a "paste a URL and get a go-live report" tool.
- Surfaces: Web, Mobile web, iOS apps, Android apps. Test types: "E2E UI, PR, dynamic, mobile native, cross-device, regression, API, voice, email, SMS" ([homepage](https://qa.tech)).
- Also offered: a **"Product Quality Audit"**. You "tell us about your product, store, or the release", then "take a quick call to scope the right flows", then get an audit. The mock-up shows "Overall score B+ 81/100, Issues caught 24 pre-release, 7 critical · 11 major · 6 minor, Critical flows 98 A, Regression coverage 67 B" [Vendor claim] ([product-quality-audit](https://qa.tech/product-quality-audit)). It is sales-led and gated behind a form.

---

## 2. How it works, end to end

### 2.1 Account structure and onboarding
- Hierarchy: **Organization** (billing, team) → **Project** (access and isolation) → **Application** (an app with its own test suite: Web, Mobile or API) → **Environment** (a deployment of that app: dev/staging/prod/market/PR preview) ([Projects](https://docs.qa.tech/core-concepts/projects), [Applications & Environments](https://docs.qa.tech/core-concepts/applications-and-environments)). [Docs]
- Tests belong to one application and can run on any of its environments without changes. Markets such as /en and /de are modelled as environments of the same app ([Applications & Environments](https://docs.qa.tech/core-concepts/applications-and-environments)). [Docs]
- Signup: GitHub, Google or email. The onboarding wizard connects GitHub and selects a repo "so PR testing works on day one". Vercel password-protected deployments are detected automatically and the user gets bypass instructions ([changelog 2026-04-16](https://qa.tech/changelog/2026-04-16-new-onboarding)). [Vendor claim]
- Tests that the chat assistant creates during project onboarding are **activated immediately** "so your first suite run has content". All other new tests start as drafts ([Test drafts](https://docs.qa.tech/core-concepts/test-drafts)). [Docs]
- POC checklist (web): network access ("1–5 days (IT)"), test accounts, `@qatech.email` allowlisting, staging URL ("not production"), scrubbed test data, WAF/CAPTCHA bypass, then project setup. It includes **pre-filled mailto links that the customer forwards to their IT team** ([POC checklist](https://docs.qa.tech/getting-started/poc-setup-checklist)). [Docs]
- Pricing FAQ: a POC "start[s] with 2–3 of your most critical journeys" with the solutions team ([pricing](https://qa.tech/pricing)). [Vendor claim]

### 2.2 Getting a URL in, and reaching it
- Each environment has a URL. PR previews are picked up from GitHub Deployments, a URL in an `@qa.tech` comment, or `applications_config`/`applicationOverrides` from CI ([Web PR testing](https://docs.qa.tech/pr-testing/agents/web)). Calling the Start Run API with a URL override auto-creates a **preview environment**. Previews inherit "preview defaults" (headers, basic auth, concurrency) and can be promoted to permanent environments ([Applications & Environments § Preview Environments](https://docs.qa.tech/core-concepts/applications-and-environments)). [Docs]
- Access kit [Docs]:
  - The bot appends `QATechBot/1.0 (+https://docs.qa.tech/bot)` to a Chromium user agent. Published IPv4 prefixes are at `app.qa.tech/.well-known/qatech-ips.json`. Reverse DNS resolves to `bot.qa.tech`. Top-level navigations are signed with **Web Bot Auth (HTTP Message Signatures)** ([QA.tech Bot](https://docs.qa.tech/bot)).
  - There are guides for IP allowlisting, Vercel Firewall bypass, the Vercel "Protection Bypass for Automation" secret, Cloudflare WAF (verified-bot rules, Free vs Enterprise plan signals) and Turnstile test sitekeys ([Environment access](https://docs.qa.tech/configuration/environment-access), [Cloudflare](https://docs.qa.tech/configuration/cloudflare-waf-turnstile)).
  - Private apps: an **SSH tunnel** (SOCKS5 through a jump host) ([SSH Tunnel](https://docs.qa.tech/configuration/ssh-tunnel)) or **`qatech tunnel`**, which exposes localhost ports as `https://<label>-<id>.quack.run` ([qatech tunnel](https://docs.qa.tech/cli/commands/tunnel)).
  - Environment-scoped **custom headers** and **HTTP basic auth** use host patterns such as `*.preview.example.com` ([Applications & Environments](https://docs.qa.tech/core-concepts/applications-and-environments)).
  - A "Production Environment" toggle exists, but "currently ... used for data collection". Safety checks are only "may add in the future" (same page).

### 2.3 Exploration: crawling and the knowledge graph
- **Crawling sessions** start from chat (`/crawl`, "Crawl the admin panel"). The assistant decides where to start (the page closest to the goal), how deep to go ("a targeted request earns a deeper exploration budget than a broad one"), how to authenticate (it reuses browser state from a passing login test, or offers to create one), and which links to skip ([Crawling](https://docs.qa.tech/core-concepts/crawling)). [Docs]
- Each crawl iteration records a **screenshot, the source action, the depth, the actions found, and an intent score** (0–40% low, 41–70% moderate, 71–100% high). Crawls stay inside the **allowed domains**. Session status is Processing / Complete / Failed / Cancelled (same page). [Docs]
- The **knowledge graph** is "a sitemap on steroids": a graph of pages and the interactions possible on them, "combined with prior knowledge of similar sites" ([Knowledge Graph](https://docs.qa.tech/core-concepts/knowledge-graph)). A QA.tech engineer wrote on HN that it is stored in **Neo4j**, with "Pages and Actions on the page as well as links to documentation sections ... descriptions, metadata and embeddings for search", and that agents "expand through the graph for more context" ([HN comment 45491051](https://news.ycombinator.com/item?id=45491051)). [Third-party, by a QA.tech employee]
- **Features API**: "Features are LLM-clustered groupings of related UI actions discovered during crawling". Each feature has pages (normalized path plus a description) and actions (text, type click/type/select, element kind, page, a reusable "entity" such as `PaymentButton`, and `similarActionCount` when actions are collapsed by entity). `search_features` takes 1–10 phrasings ([Get feature](https://docs.qa.tech/api-reference/features/get-feature), [MCP](https://docs.qa.tech/integrations/mcp)). [Docs]
- **Coverage page**: "maps your application's features, shows which ones have test coverage, and surfaces gaps", with a timeline of coverage over time ([changelog 2026-04-23](https://qa.tech/changelog/2026-04-23-coverage-available-to-all-users)). [Vendor claim]
- **Project Summary**: an AI-generated overview of the site (purpose, key flows, important pages, integrations). It is always in chat context and is also given to the test agent ([Knowledge](https://docs.qa.tech/core-concepts/knowledge)). [Docs]
- Per the pricing FAQ, the agent "learns your app by crawling it and building a feature graph – no pre-configuration needed" ([pricing](https://qa.tech/pricing)). [Vendor claim]

### 2.4 Knowledge, rules and context
The [Knowledge](https://docs.qa.tech/core-concepts/knowledge) page describes these layers [Docs]:
- **Assistant Rules**: used by the chat assistant when it creates tests.
- **PR Review Rules**: there is a "Browse Library" of curated templates covering cross-device coverage, auth dependencies, ticket acceptance criteria and monorepo apps.
- **Agent Rules**: used at execution time, with **targeting filters** by application, label, scenario or URL path. Examples: "Tests should fail if obvious typos or broken layouts are detected" and "Login requires SMS 2FA. The code will be available in the test inbox."
- **Agent Visuals**: uploaded images of icons and buttons that help the agent recognise UI elements.
- **Library**: URLs that are crawled and indexed, plus text notes. With GitHub code access enabled, a repo scan adds a "Code gating facts (from repository)" item covering auth classes, feature/plan flags and setup preconditions ([GitHub](https://docs.qa.tech/configuration/github-app)).
- **Memories**: facts the assistant learns during chats. Users can review, edit and delete them.
- **Creation vs execution split.** The library, memories and knowledge graph are used **only when tests are created**. At run time the agent sees only the test's goal and steps, attached knowledge items, matching Agent Rules, Agent Visuals and the Project Summary. "Semantic search does not run at execution time." The stated benefit is that updating knowledge does not change tests that are already running.

### 2.5 How tests are written
- **Natural language through the AI Chat Assistant**, which has "20+ specialized tools". Examples: "Generate 5 tests for the checkout flow", "Create tests from PROJ-1234", "Create tests for the changes in this PR". Suggestions appear as a review panel with **Add Selected Tests** / **Activate selected tests** ([AI Chat Assistant](https://docs.qa.tech/core-concepts/ai-chat-assistant), [Creating Tests](https://docs.qa.tech/best-practices/creating-tests)). [Docs]
- When asked for tests, the assistant "prioritize[s] revenue-critical flows first (checkout, payments, bookings)" (same page). [Docs]
- A test has a **Goal** (action-oriented, "what to do"), an **Expected result** (an observable end state), generated **Steps**, a start URL path, configs, dependencies, agent settings, an owner and a classification (**POSITIVE/NEGATIVE**). The recommended size is "10 steps or less"; longer tests should be split with dependencies ([Creating Tests](https://docs.qa.tech/best-practices/creating-tests), [Get run test case](https://docs.qa.tech/api-reference/runs/get-run-test-case)). [Docs]
- **Steps are generated by a first run** (a "burn-in" run). The test opens in an editor with goal/steps on the left and the execution trace on the right, plus **Save & Run** ([Creating Tests](https://docs.qa.tech/best-practices/creating-tests), [Create test case API](https://docs.qa.tech/api-reference/test-cases/create-test-case)). [Docs]
- **Edits in chat** show a **visual diff**, then "the test runs automatically to validate". Bulk edits are supported ("Add logout step to all checkout tests") ([AI Chat Assistant](https://docs.qa.tech/core-concepts/ai-chat-assistant)). [Docs]
- Inputs: PDFs (text and images extracted), images, text files, pasted checklists, and imports from TestRail and Xray cases. A test created from a TestRail case keeps a `TestRail 1234` badge ([TestRail](https://docs.qa.tech/integrations/testrail)). [Docs]
- Lifecycle: **Draft / Active / Archived**. Drafts are skipped by plan runs. Every save creates an immutable **revision** (the diff is shown as JSON and there is no restore button) ([Test drafts](https://docs.qa.tech/core-concepts/test-drafts), [Revision History](https://docs.qa.tech/test-features/revision-history)). [Docs]
- **Scenarios** (folders around user flows that contain positive and negative cases) and **labels** (`regression`, `auto-added`, `ephemeral`) ([Tests and Results](https://docs.qa.tech/core-concepts/tests-and-results)). [Docs]
- **Shared steps** come in three patterns: a Resume-From dependency (run once), an Agent Rule "procedure" referenced by name (runs fresh every time), or a library text item copied into each test ([Shared Steps](https://docs.qa.tech/core-concepts/shared-steps)). [Docs]
- **Configs instead of variables.** There is "no `{{variable}}` syntax". A config (credentials, custom fields, API key, file, email, SMS number, API call) is passed to the agent with its name and description, and the agent decides where to use it. Steps say "Log in with the configured admin credentials". Configs support **per-environment overrides** ([Test Data](https://docs.qa.tech/core-concepts/test-data), [Configs](https://docs.qa.tech/core-concepts/configs)). [Docs]

### 2.6 How tests are stored and organised for runs
- **Test Plans** are named groups of tests with per-application parameters (environment and device preset). Precedence is project < plan < per-run API ([Test plans](https://docs.qa.tech/core-concepts/test-plans)). [Docs]
- **Dependencies** [Docs] ([Test Dependencies](https://docs.qa.tech/core-concepts/dependencies)):
  - *Resume From* inherits cookies, localStorage, sessionStorage and output data. A test can have only one parent, and it works only within the same environment.
  - *Wait For* enforces order and passes output data, but starts from a fresh browser.
  - If any dependency fails, dependents are skipped.
  - **Output values**: text the agent saves explicitly, which works across sessions and apps. **Clipboard**: restored automatically along a Resume-From chain.
  - Multi-user scenarios use separate login roots so sessions stay isolated.
- **Dependency output states**: a Resume-From parent that passed within the **Session State Lifetime** (6h default, configurable from 5 minutes to 7 days per application) is skipped, and its saved browser state is reused. **Run w. Dependencies** forces fresh runs ([Output states](https://docs.qa.tech/core-concepts/output-state-optimization), [Session State Lifetime](https://docs.qa.tech/core-concepts/session-state-lifetime)). [Docs]
- **Session sync**: for single-use refresh tokens (WorkOS AuthKit, Auth0, Okta), the newest value of listed cookie or storage keys is propagated to all browsers resuming the same login, and refreshes are serialized ([Session sync](https://docs.qa.tech/core-concepts/session-sync)). [Docs]

### 2.7 How tests run
- **Agents and models** ([Agents](https://docs.qa.tech/build-tests/agents)) [Docs]:
  - Web default **Fast-v3 (GPT-6 Luna)**. Fast-v2 is GPT-5.6 Luna. **Intelligent-v2 (Claude Sonnet 5)** is described as "More capable. Recommended for complex tests".
  - Mobile and API tests use "Intelligent".
  - Resolution order: per-test setting > application default > QA.tech default.
- The agent uses "a combination of the DOM and visual models" ([Troubleshooting](https://docs.qa.tech/best-practices/troubleshooting)). [Docs] In 2024 the agent was "RAE-agent (Reason-Act-Evaluate) ... GPT-4 for reasoning, paired with custom models for UI understanding", with a fine-tuned MiniCPM ([blog: humans vs AI](https://qa.tech/blog/qa-testing_humans-vs-ai)). [Vendor claim]
- Trace tool names include `click`, `type`, `navigate` and `evaluate` ([trace API](https://docs.qa.tech/api-reference/runs/get-run-test-case-trace)). [Docs]
- **Agent Cache** (beta, on by default) stores the reasoning decisions from successful runs, keyed on visible page content. It invalidates when the page changes "significantly", never caches failed runs, and entries expire after 30 days. Each reasoning step otherwise costs "2–5 seconds" ([Agent Cache](https://docs.qa.tech/core-concepts/agent-cache)). [Docs]
- **Parallelism**: independent chains run in parallel. With no limit set, runs auto-scale to "approximately 100 concurrent agents". A per-environment **Maximum Concurrent Tests** cap can be set, and the most restrictive cap in a run wins ([Parallel Tests](https://docs.qa.tech/core-concepts/parallel-test-execution), [Test plans](https://docs.qa.tech/core-concepts/test-plans)). [Docs]
- Triggers: a UI button, **cron schedules** on plans, the REST API (`POST /v1/run`), the CLI (`qatech run`), GitHub/GitLab/Bitrise/Envoyer, **Automations** (cron in an IANA timezone, or a webhook, that start a plan run *or an unattended chat with a prompt*), chat `/regression`, and MCP ([Running Tests](https://docs.qa.tech/best-practices/running-tests), [Create automation](https://docs.qa.tech/api-reference/automations/create-automation)). [Docs]
- A **live screen stream** of the running browser is available. The BankID workaround uses it: a human scans the QR code while the test waits up to 10 minutes ([BankID](https://docs.qa.tech/applications/se-bank-id)). A live **run grid** shows tiles of in-progress runs ([changelog 2026-09-17](https://qa.tech/changelog/2026-09-17-full-device-frames-in-the-run-grid)). [Docs/Vendor claim]

### 2.8 Logins, 2FA, email and SMS
The [Authentication](https://docs.qa.tech/best-practices/handle-auth) page covers these methods [Docs]:
- Username/password and email/password configs. An HTTP Basic Auth checkbox is distinct from login forms.
- **TOTP 2FA**: paste the `otpauth://totp/...` URI decoded from the QR code, and the agent generates a fresh code during login. No explicit step is needed.
- **Email**: built-in inboxes on `@qatech.email` in three kinds: a single-use address per run, a permanent project address `prj-xxxxx@`, and a magic-link address `magic-login-xxxxx@`. The agent can *verify receipt*, *click a link* and *extract an OTP*. It polls for up to **3 minutes**, sees only emails received **after the test started**, matches recipients strictly, matches content in natural language, and sees a text summary rather than raw HTML. A manual inbox viewer lives under Settings → OS Tools ([Email Inbox](https://docs.qa.tech/test-features/email-inbox)).
- **SMS**: a leased phone number per run through an "SMS Phone Number" config. **Only Sweden (SE)** is supported ([SMS Inbox](https://docs.qa.tech/test-features/sms-inbox)).
- API-key configs: masked in the UI, given in full to the agent. "API Call Configuration" lets a UI test fetch tokens or data by HTTP ([API Calls](https://docs.qa.tech/test-features/api-calls)).
- BankID: a staging stub, or a manual QR scan through the live stream.
- **Not supported**: CAPTCHA (reCAPTCHA, hCaptcha) and external inboxes (Gmail/Outlook). SSO/SAML and OAuth "may need" a test IdP or a stubbed provider ([POC checklist](https://docs.qa.tech/getting-started/poc-setup-checklist)).
- **Security warning in their own docs**: "Config data (including passwords and credentials) is **stored unencrypted** and is passed directly to AI language models during test execution" ([Configs](https://docs.qa.tech/core-concepts/configs)).

### 2.9 How a result is judged ("verification")
- **Assessment Agent (Test Verdict Agent).** Rolled out to everyone in Apr 2026: "Every run now produces a structured verdict including key observations, expected behavior, actual behavior, and a confidence score." It reads **network logs** (filterable by URL pattern and errors) and **console output**. It was tuned so a 404 or 401 in the network log does not fail a test whose user-facing step succeeded ([changelog 2026-04-15](https://qa.tech/changelog/2026-04-15-test-verdicts-you-can-trust), [2026-03-10](https://qa.tech/changelog/2026-03-10-network-console-signals-for-evaluation)). [Vendor claim, confirmed by the API schema below]
- **Error classification**: ERROR runs are split into **agent problems**, **platform errors** and **external factors (target app down)** ([changelog 2026-02-04](https://qa.tech/changelog/2026-02-04-why-did-this-run-error)). The API exposes `errorCode` (`TEST_FAILED` vs `AGENT_*` / `PLATFORM_*`) ([Get run test case](https://docs.qa.tech/api-reference/runs/get-run-test-case)). [Docs]
- **Regression review agent** ([Regression review agent](https://docs.qa.tech/regression-testing/regression-review-agent)) [Docs]:
  - It runs after every test plan run. "A red test is not a finding until the agent has looked at it. A browser agent is nondeterministic, so one failed attempt is weak evidence."
  - It reads each non-passing test's assessment plus its **recent history**. Mostly-passing-then-failing means flaky; consistently failing means real. When the assessment is unclear, it opens screenshots and compares them **with the last passing result**.
  - **Groups failures by root cause**: if login fails, the tests behind it are "unverifiable, not broken".
  - Cause taxonomy: **product bug, outdated test, test data/state, timing, agent mistake, environment, credentials/third party**. "All results from the test plan count as evidence. If login passed in other tests, the failure is not a credentials problem."
  - **Reruns are hypothesis tests.** Timing problems rerun as-is. Agent problems rerun on a more capable agent. A data clash reruns alone. A blocked test reruns through its upstream test. A clear bug with no recent passes is not rerun. Limits: **at most 2 reruns per test, 3 rounds**. "A test that fails the same way twice is not flaky."
  - Blockers only a person can fix become **Todos**, one per need, deduplicated by adding occurrences. The agent never edits tests during a review.
  - **Verdict**: **Verified / Needs attention / Broken**, with a headline such as "2 issues to fix" or "Blocked by an expired license". Sections: Issues (one per root cause, expected vs actual), Setup not a code bug, Flaky passed on retry, Tests to update.
  - Notifications and CI status wait for the review. A "Broken" verdict always reports failed. Flakes that pass on rerun report green. A review gives up after 4h and falls back to raw results.
- **PR review self-check**: after testing, the agent audits its own work ("did it actually verify the highest-risk changes? ... reach the right outcome through the wrong path?"), creates or edits tests and reruns them, and lists unreachable areas under "Suggestions" with a "Fix in chat" link ([changelog 2026-06-29](https://qa.tech/changelog/2026-06-29-pr-reviews-catch-coverage-gaps)). [Vendor claim]

### 2.10 Re-runs, maintenance and "self-healing"
- QA.tech's position is that they don't do "self-healing" because goal-based tests have no locators to heal. The blog argues that "a test that heals when it should fail is worse than a test that breaks" ([blog: self-healing misconceptions](https://qa.tech/blog/self-healing-tests-misconceptions)). [Vendor claim]
- What maintains the suite in practice: the agent cache invalidates on page change, steps get regenerated or edited through chat, the regression review lists "Tests to update", and the **post-merge agent** acts after a PR merges. That agent can *promote* the review's draft tests (activate them and label `regression` + `auto-added`), *update* tests the merge changed, *convert stale tests to draft* ("only with strong, diff-grounded evidence"), and add tests to plans. "The prompt is the agent's entire goal" ([GitHub PR testing § Post-merge agent](https://docs.qa.tech/pr-testing/github)). [Docs]
- Rerun options: `rerun_run` with `failedOnly: true` or a subset ([Rerun run](https://docs.qa.tech/api-reference/runs/rerun-run)), GitHub's "Re-run" button on the check, or an `@qa.tech` comment. [Docs]

### 2.11 Bug deduplication
- **Issues**: "Each issue has a unique fingerprint based on the test case and project. If the same test fails across multiple runs, it creates one issue with multiple occurrences." Run-level issues are "deduplicated and aggregated across its test cases" ([Issues](https://docs.qa.tech/core-concepts/issues), [Get run issues](https://docs.qa.tech/api-reference/runs/get-run-issues)). [Docs]
- Hypothesis: because the failed-test fingerprint is (test case, project), two different bugs hit by the same test collapse into one issue, and one bug hit by several tests creates several failed-test issues. The regression review's root-cause grouping compensates for this at report level.
- PR-created tests: "reading all existing tests first and using semantic deduplication" ([PR Testing](https://docs.qa.tech/pr-testing/overview)). Todos: "A matching open todo gets a new occurrence instead of a duplicate" ([Regression review agent](https://docs.qa.tech/regression-testing/regression-review-agent)). [Docs]

### 2.12 PR testing ("change review")
([PR Testing overview](https://docs.qa.tech/pr-testing/overview)) [Docs]
- Pipeline: classify the diff (user-facing vs docs/infra), assess coverage by matching changes semantically to test goals, analyse risk, create tests only for gaps, run on the preview, then post the review.
- The **risk model** weighs **blast radius** (the number of flows or surfaces affected, including shared components), **flow centrality** (auth, sign-up, payments and user data get more scrutiny) and **residual coverage**. This yields Low / Medium / High / Not assessed depth. "Diff size alone does not determine risk." "Every user-facing functional change still gets direct success-path coverage."
- Context priority: PR description, then linked Jira/Linear tickets (keys found in the title, branch or commits), then changed files, then commits ([PR best practices](https://docs.qa.tech/best-practices/pr-testing)).
- PR keywords such as "mobile", "tablet", "responsive" or "Safari mobile" make the agent switch device presets.
- **PR triage prompt**: natural-language skip rules that see the title, the first 2,000 characters of the description, the branches, the author, deployments and changed paths, but not the diff. A PR changing more than 40 files is always reviewed ([PR triage](https://docs.qa.tech/pr-testing/pr-triage)).
- "Prepare" mode starts research and test creation before the preview deploy finishes, so the review overlaps with the deploy ([GitHub PR testing](https://docs.qa.tech/pr-testing/github)).
- Reviews "focus on test results only – no code quality opinions".

---

## 3. Feature inventory

| Area | Feature | Source |
|---|---|---|
| Test generation | Chat assistant generates tests from a description, a ticket (Jira/Linear), a PR, a PDF, images, a pasted checklist, TestRail or Xray cases; templates from existing tests; bulk edits with diffs | [AI Chat](https://docs.qa.tech/core-concepts/ai-chat-assistant), [TestRail](https://docs.qa.tech/integrations/testrail), [Xray](https://docs.qa.tech/integrations/xray) |
| Test generation | PR-driven gap tests (draft and "ephemeral", promotable after merge) | [PR Testing](https://docs.qa.tech/pr-testing/overview) |
| Exploration | Crawling sessions focused on a goal, with intent scores; knowledge graph; LLM-clustered "features"; Coverage map and timeline; Project Summary | [Crawling](https://docs.qa.tech/core-concepts/crawling), [Features API](https://docs.qa.tech/api-reference/features/list-features), [changelog](https://qa.tech/changelog/2026-04-23-coverage-available-to-all-users) |
| Exploratory runs | "Exploratory testing" listed as a plan feature; "every PR gets a full exploratory pass" [Vendor claim] | [pricing](https://qa.tech/pricing), [homepage](https://qa.tech) |
| Regression | Test plans, cron schedules, CI triggers, the regression review agent with verdicts, post-merge suite maintenance | [Regression](https://docs.qa.tech/regression-testing/overview) |
| Issues | Auto-detected failed tests, console errors, WCAG violations (axe-core), and a `HOSTING` type (undocumented); severity MINOR/MAJOR/CRITICAL; ACTIVE/IGNORED; first/last seen; occurrences; help URL | [Issues](https://docs.qa.tech/core-concepts/issues), [List issues](https://docs.qa.tech/api-reference/issues/list-issues) |
| Evidence | Per-step screenshots, video recording, agent reasoning, tool calls, console log, network log (URL/method/status/duration/error), API call bodies, Copy-as-cURL, final screenshot, the egress IP used | [Get run test case](https://docs.qa.tech/api-reference/runs/get-run-test-case), [logs](https://docs.qa.tech/api-reference/runs/get-run-test-case-logs), [trace](https://docs.qa.tech/api-reference/runs/get-run-test-case-trace) |
| Accessibility | axe-core WCAG 2.0 A/AA/AAA, 2.1 A/AA, 2.2 AA on every visited page. No colour contrast, no iframes, `region` and `landmark-one-main` disabled, max 10 per session | [Issues](https://docs.qa.tech/core-concepts/issues) |
| Accessibility emulation | Device-preset color-scheme (dark), forced-colors (high contrast) and reduced-motion | [Device Presets](https://docs.qa.tech/test-features/device-presets) |
| Performance | **None documented.** No Lighthouse or Core Web Vitals; "performance" in the docs refers only to their own run speed | grep of all 170 docs pages |
| Security | **None documented** (no headers, TLS or vuln checks). The production toggle mentions "more intensive security testing" only as a future possibility | [Applications & Environments](https://docs.qa.tech/core-concepts/applications-and-environments) |
| i18n / geo | Device-preset **Locale**, **Timezone**, and a **"Browse from"** residential proxy by country or US state. Locale and timezone follow the location automatically. Per-locale crawls are recommended. "Geo localization and i18n testing" is a Growth+ feature | [Device Presets](https://docs.qa.tech/test-features/device-presets), [localization use case](https://qa.tech/use-cases/localization-testing), [pricing](https://qa.tech/pricing) |
| RTL / Arabic | **Nothing documented** | grep of the docs |
| Responsive | Desktop 1280×800, Tablet 768×1024, Mobile 375×667, custom resolution (max 1280×1024), user agent; one plan per preset or a per-run override | [Test Responsiveness](https://docs.qa.tech/test-features/test-responsiveness) |
| Visual | No pixel diffing; "the agent evaluates the rendered UI visually each run"; explicit visual assertions in plain language [Vendor claim] | [visual regression use case](https://qa.tech/use-cases/visual-regression-testing) |
| Mobile native | iOS Simulator and Android Emulator in the cloud (Appetize is mentioned for "other apps"); tap/swipe/type/home/back/deep links/GPS/rotation (Android); up to 3 companion apps; network logs; live view. Real devices "coming soon". Must be enabled per org | [Mobile](https://docs.qa.tech/test-features/mobile-app-testing) |
| API | An API agent writes and runs validation code (shell/Node 24/Bun/Python 3.14) in a sandbox restricted to the target host; HTTPS public only; 10-minute sandbox, 50 steps | [API Testing](https://docs.qa.tech/core-concepts/api-testing) |
| Voice | An "Audio Input" config plays an uploaded clip into the browser microphone; assert on the transcript and on ASR network calls (web only) | [voice testing](https://qa.tech/product/voice-testing) |
| Email / SMS / 2FA | `@qatech.email` inboxes (single-use, project, magic link), SMS numbers (Sweden only), TOTP from an otpauth URI | §2.8 |
| Files | Default upload fixtures (images labelled with their resolution, PDF, JSON, TXT); custom files up to 250MB filtered by the `accept` attribute; the assistant can generate JSON/CSV/MD/HTML/YAML files; downloads detected (30s, 100MB) | [File Uploads](https://docs.qa.tech/test-features/file-uploads), [Downloads](https://docs.qa.tech/test-features/file-downloads) |
| Browser dialogs | `alert()` is auto-accepted and its text captured; confirm/prompt/beforeunload "on request" | [Dialog Handling](https://docs.qa.tech/test-features/dialog-handling) |
| Multi-user / multi-app | Separate login roots, Wait For with output values, cross-application chains | [Dependencies](https://docs.qa.tech/core-concepts/dependencies), [Cross-app](https://docs.qa.tech/test-features/cross-application-tests) |
| PR / CI | GitHub App (auto review, `@qa.tech` comment, sticky comment, `QA.tech / PR Review` check as a merge gate), Change Review Action, prepare/review jobs, after-merge reviews, GitLab MRs, Bitrise (mobile), Envoyer (plans only), generic HTTP API for Bitbucket/Jenkins/CircleCI. Auto-detects Vercel, Netlify, Render, Railway and Fly.io previews | [GitHub PR testing](https://docs.qa.tech/pr-testing/github), [GitHub App](https://docs.qa.tech/configuration/github-app) |
| Code access | Clones mapped repos (on by default for new mappings) for source search in chat and reviews; scans "code gating facts" | [GitHub App § Code access](https://docs.qa.tech/configuration/github-app) |
| Chat / ChatOps | In-app chat; Slack tools (read and post in public channels, post screenshots); custom MCP servers as tools for the chat, with per-tool Allowed / Needs approval / Denied | [Slack](https://docs.qa.tech/integrations/slack), [AI Chat § Custom MCP](https://docs.qa.tech/core-concepts/ai-chat-assistant) |
| Notifications | Slack, MS Teams (webhook), email per plan; always or failure-only; per-run overrides including `type:"none"`; weekly summary email (Mondays 06:00 CET) | [Notifications](https://docs.qa.tech/core-concepts/notifications) |
| Trackers | Export issues to Jira (Cloud only), Linear, Trello (manual, not synced); read Jira/Linear tickets for context; create tickets from chat | [Jira](https://docs.qa.tech/integrations/jira), [Linear](https://docs.qa.tech/integrations/linear) |
| Developer tooling | REST API, **MCP server (51 tools: 29 read, 22 write)**, CLI (`qatech`, every command supports `--json` and non-zero exits), `qatech init` writes a Claude Code subagent and skill, `qatech mcp configure` | [MCP](https://docs.qa.tech/integrations/mcp), [CLI](https://docs.qa.tech/cli/overview), [init](https://docs.qa.tech/cli/commands/init) |
| Automations | "When X, do Y": cron/webhook → run a plan **or start an unattended chat with a prompt** | [Create automation](https://docs.qa.tech/api-reference/automations/create-automation) |
| Reporting | Status badges (SVG per plan), Prometheus `/v1/metrics`, "Time Saved" estimate, "My items" owner dashboard, coverage reports, execution performance reports (Growth+) | [Status Badges](https://docs.qa.tech/integrations/status-badges), [metrics](https://docs.qa.tech/api-reference/metrics/get-project-metrics), [Time Saved](https://docs.qa.tech/core-concepts/time-saved), [Ownership](https://docs.qa.tech/core-concepts/ownership) |
| Exports | **Regulatory test-record zip** (EU MDR, IEC 62304, ISO 13485, ISO/IEC/IEEE 29119-3 layout, every step and action with screenshots and recordings, raw logs, JUnit XML, SHA-256 manifest, no links back to QA.tech); test-case export (JSON, with jq→CSV recipes) | [Export run test record](https://docs.qa.tech/api-reference/runs/export-run-test-record), [Exporting test cases](https://docs.qa.tech/api-reference/exporting-test-cases) |
| Team / org | Owner/Admin/Member roles, invites, verified domains, auto-join, SAML SSO (plan feature, not enforced, no SCIM), test and plan **ownership** | [Roles](https://docs.qa.tech/core-concepts/roles-and-permissions), [Org access](https://docs.qa.tech/configuration/organization-access), [Ownership](https://docs.qa.tech/core-concepts/ownership) |
| Billing controls | Spending limits that **block runs** at the limit; monthly overage window | [changelog 2026-03-18](https://qa.tech/changelog/2026-03-18-spending-limits-with-enforcement), [2026-03-23](https://qa.tech/changelog/2026-03-23-yearly-subscriptions-metered-window) |

---

## 4. Report and issue formats in detail

### 4.1 One test execution ("run test case")
Fields from [GET /v1/run-test-case/{shortId}](https://docs.qa.tech/api-reference/runs/get-run-test-case) [Docs]:
- `status` (INITIATED/RUNNING/COMPLETED/ERROR/CANCELLED), `result` (PASSED/FAILED/SKIPPED), `resultTitle` (a short human failure reason), `evaluationThought` (the evaluator's reasoning), `errorCode` (`TEST_FAILED` vs `AGENT_*`/`PLATFORM_*`), `classification` (POSITIVE/NEGATIVE), `promptGoal`, `promptExamples` (success criteria), `durationMs`, `url` (durable deep link), `screenshotUrl`, `recordingUrl` (video), `outboundIpAddress`.
- `assessment`:
  - `shortDescription`: the verdict summary with **`[step:N]` references into the execution**
  - `confidence` (0–100)
  - `expectedBehavior` and `actualBehavior`
  - `notesAndHypotheses` (root-cause hypotheses)
  - `keyObservations[]` as `{stepIndex, observation}`
  - `issues[]` as `{severity: CRITICAL|MAJOR|MINOR, title, description, category e.g. unexpected_behavior | network_error | data_mismatch}`
- Companion endpoints:
  - **screenshots** for up to 6 given step indices (base64, page URL per step) ([screenshots](https://docs.qa.tech/api-reference/runs/get-run-test-case-screenshots))
  - **trace**: per step `reasoning`, `toolCalls[{name, arguments}]`, `toolResult`, `screenshotUrl`, timings; paginated ([trace](https://docs.qa.tech/api-reference/runs/get-run-test-case-trace))
  - **logs**: `network` (url, method, statusCode where 0 means never completed, durationMs, isError, errorText e.g. `net::ERR_ABORTED`, names of custom headers but never values), `console` (level, message, source, line, column, relative timestamp), `apiCalls` (with truncated bodies) ([logs](https://docs.qa.tech/api-reference/runs/get-run-test-case-logs))
  - **history**: the last N executions with result, errorCode and duration, "for flaky-vs-consistent analysis" ([history](https://docs.qa.tech/api-reference/runs/get-test-case-history))
- UI: the test editor has goal/steps/settings on the left and the **execution trace (tracer)** on the right. The Action Log shows a network icon (request/response details, Copy as cURL) and a terminal icon (command, stdout/stderr, exit code) ([Creating API Tests](https://docs.qa.tech/best-practices/creating-api-tests)). Results can be filtered by result, status, name and owner, and the filters persist in the URL ([Tests and Results](https://docs.qa.tech/core-concepts/tests-and-results)).

### 4.2 An issue
- Issue page: **severity and status**, **first seen / last seen**, **occurrences** (run plus URL), **Help** (WCAG links for accessibility issues), and **Ignore / Revert** ([Issues](https://docs.qa.tech/core-concepts/issues)). [Docs]
- API fields: `shortId, title, description, severity, status, issueType (ACCESSIBILITY|CONSOLE|HOSTING|FAILED_TEST), helpUrl, createdAt, lastOccurredAt, url, tags, occurrences[{runShortId, runTestCaseShortId, testCaseName, detectedAt}]` ([Get issue](https://docs.qa.tech/api-reference/issues/get-issue)). [Docs]
- Exported ticket: title prefixed with the short ID (`[iss_abc] Login button stays disabled`). The description contains **summary, test intent, test steps, what went wrong, evaluator notes, evidence (screenshots and console details), a link back**. Jira gets a `qatech` label. Console errors include level, file, line and message ([Issues § What Gets Exported](https://docs.qa.tech/core-concepts/issues)). [Docs]
- Console errors are "typically filed as low-severity". Accessibility issues are filed as minor findings ([accessibility use case](https://qa.tech/use-cases/accessibility-testing)).
- UI limitation: "There is no Issues item in the sidebar and no project-wide issues list." Issues are reached from a test result ([Issues](https://docs.qa.tech/core-concepts/issues)). [Docs] The homepage mock-up still shows an issues table with Title / Severity / Type ([homepage](https://qa.tech)).

### 4.3 Test-plan run summary (regression review)
- The **Analysis** tab opens by default. It shows a verdict (Verified / Needs attention / Broken), a one-line headline, a short coverage and reruns summary, then sections: **Issues** (one per root cause, expected vs actual, linked results), **Setup, not a code bug** (with the "ask for a person" and a todo), **Flaky, passed on retry** (likely cause and suggested fix), **Tests to update** (what the test should say instead). "Pass and fail counts always come from the real results, not from the review." The reasoning lives in a linked **Review chat** where users can ask follow-up questions ([Regression review agent](https://docs.qa.tech/regression-testing/regression-review-agent)). [Docs]
- A **Grid** tab shows live tiles of each running test ([changelog 2026-09-17](https://qa.tech/changelog/2026-09-17-full-device-frames-in-the-run-grid)). [Vendor claim]

### 4.4 PR review
([GitHub PR testing](https://docs.qa.tech/pr-testing/github), [overview](https://docs.qa.tech/pr-testing/overview)) [Docs]
- **One sticky comment per PR**, edited in place while testing with a checklist: reading PR → exploring codebase → planning tests → running tests (n/m) → checking results.
- The second line is a **machine-readable hidden marker**: `<!-- qa.tech:state=running sha=abc1234 tests=5/9 -->`.
- The final comment contains: verdict (pass / fail / unable to verify), **risk level and rationale under the headline**, what was tested, a results summary of patterns, a table of individual test results, earlier reviews of the same PR, and a collapsible **Suggestions** section with "Fix in chat" links for blocked areas.
- An eyes-emoji reaction acknowledges the triggering comment. There is an introduction comment when no preview exists yet and a "waiting for deployment" comment.
- Check run `QA.tech / PR Review`: in progress, then approve / request changes / comment. It shows "Draft PR" or "Review skipped" (with the reason) when skipped. It can be required in branch protection.

### 4.5 Notifications
- Run completion (Slack/Email/Teams): status, plan name, start time and duration, total/failed/error counts, **up to 5 failed tests with failure reasons**, and a results link. The weekly email has tests executed, pass %, time saved, **suggested new tests** and a run summary ([Notifications](https://docs.qa.tech/core-concepts/notifications)). [Docs]

### 4.6 Export archive
- A zip "in a regulatory test record layout" with a README, every step and action with screenshots and recordings, raw logs, **JUnit XML**, and a manifest with the **SHA-256 of every file**. The zip's own SHA-256 is returned, and a signed download URL is valid for 1 hour ([Export run test record](https://docs.qa.tech/api-reference/runs/export-run-test-record)). [Docs]

---

## 5. Pricing and plans

### Current (late Oct 2026): no public prices
From [qa.tech/pricing](https://qa.tech/pricing), where every tier says "Talk to us":

| | Starter | Growth (Popular) | Enterprise |
|---|---|---|---|
| Users | 1 | up to 5 | custom |
| Model | standard | standard | **fine-tuned model option** |
| Environments | 2 | custom | unlimited |
| Web + exploratory testing | ✓ | ✓ | ✓ |
| Mobile, API, voice, **dynamic PR testing**, **geo/i18n testing** | ✗ | ✓ | ✓ |
| Multi-app flows, **scheduled test plans** | ✗ | ✓ | ✓ |
| "Quicker test runs" | ✗ | ✗ | ✓ |
| Coverage reports, execution performance reports | ✗ | ✓ | ✓ |
| Data retention | 30 days | 90 days | custom |
| MCP / API / CLI, custom MCP | ✗ | ✓ | ✓ |
| Onboarding | self-serve | guided PoC | guided PoC |
| Shared Slack/Teams channel | ✗ | ✓ | ✓ |
| SSO + enforced MFA, SSH tunnels, custom security review, SLA | ✗ | ✗ | ✓ |

- Common to all tiers: unlimited test creation, parallel runs, spending limits and budget alerts, SOC 2.
- Pricing FAQ: "Test creation, chat, and maintenance are always included – only test executions count toward your plan, with a fair-usage policy" [Vendor claim]. Out of credits: one PR comment with an upgrade link, and no tests run ([PR Testing FAQ](https://docs.qa.tech/pr-testing/overview)). [Docs]

### Price history (Wayback Machine)
- **Aug 2024**: Starter **$99/mo per team** (1 project, up to 20 tests, 20 runs/mo). Pro **$89/mo per dev** (3 projects, 50 tests, 50 runs/mo). Custom ([snapshot](https://web.archive.org/web/20240816060148/https://qa.tech/pricing)).
- **Mar 2025**: "Pay as you go" **$990/mo including 1,000 test-case executions, $1 per extra execution** ([snapshot](https://web.archive.org/web/20250327103442/https://qa.tech/pricing)).
- **Nov 2025 to at least Apr 2026** ([Nov 2025](https://web.archive.org/web/20251112022142/https://qa.tech/pricing), [Apr 2026](https://web.archive.org/web/20260411170204/https://qa.tech/pricing)), all with unlimited users, projects, environments and parallel runs:
  - **Starter $624/mo monthly or $499/mo annual**: 500 executions, +$1 each over. Free trial with 500 executions, later "Free 14 days trial" ([Jan 2026](https://web.archive.org/web/20260119200304/https://qa.tech/pricing)).
  - **Growth $1,249 / $999**: 1,500 executions, +$0.80.
  - **Scale $2,499 / $1,999**: 3,000 executions, +$0.70.
  - **Custom**: "heavy volume-based discount", fine-tuned model.
  - Definition: "10 test cases that you execute 100 times a month or 500 test cases that you execute 2 times a month → 1,000 test executions."
- **By Jun 2026** prices were removed in favour of "Talk to us", with seat-limited tiers ([Jun 2026 snapshot](https://web.archive.org/web/20260612181445/https://qa.tech/pricing)).
- Hypothesis: the effective cost is still roughly $1 → $0.70 per test execution at list price. A full A–Z pass of a site (hundreds of test executions) would cost hundreds of dollars per run at those rates.

---

## 6. Weaknesses, complaints and limits

### Limits documented by QA.tech itself [Docs]
1. **Not URL-in or self-serve for real coverage.** The POC needs network allowlisting ("1–5 days (IT)"), test accounts, email allowlisting, seeded data and WAF bypasses ([POC checklist](https://docs.qa.tech/getting-started/poc-setup-checklist)). The "Product Quality Audit" requires a call ([audit](https://qa.tech/product-quality-audit)).
2. **No performance or security testing** (nothing in the 170 docs pages). Server-side errors are "not detected" (they recommend Sentry), and **network request failures are logged but never filed as issues** ([Issues](https://docs.qa.tech/core-concepts/issues)).
3. **Shallow accessibility**: axe-core only, **no colour contrast**, **no iframes**, `region`/`landmark-one-main` disabled, **max 10 issues per session**, filed as minor ([Issues](https://docs.qa.tech/core-concepts/issues), [Limits](https://docs.qa.tech/core-concepts/limits)).
4. **Telemetry caps**: 100 console logs, 1,000 network requests and 10 a11y issues per session; anything above the cap is silently dropped ([Limits](https://docs.qa.tech/core-concepts/limits)).
5. **Browser coverage**: the bot UA is "typically a standard Chromium-based string" ([Bot](https://docs.qa.tech/bot)). No Firefox or WebKit engine is documented, and "Safari" appears only as a UA preset. Max viewport is 1280×1024, and the model is "optimized for ... 1280×800" ([Device Presets](https://docs.qa.tech/test-features/device-presets)).
6. **Auth gaps**: no CAPTCHA support; no external inboxes; email visible only after test start with a 3-minute wait; SMS only in Sweden; BankID needs a stub or a human ([Authentication](https://docs.qa.tech/best-practices/handle-auth), [Email](https://docs.qa.tech/test-features/email-inbox), [SMS](https://docs.qa.tech/test-features/sms-inbox)).
7. **Credentials stored unencrypted and sent to the LLM** ([Configs](https://docs.qa.tech/core-concepts/configs)).
8. **Payments**: no built-in payment testing; they advise sandbox modes and stubs. The geo "Browse from" proxy **blocks Stripe API and Braintree hosts** (`ERR_TUNNEL_CONNECTION_FAILED`) ([Device Presets](https://docs.qa.tech/test-features/device-presets)).
9. **Dialogs**: only `alert()` by default. **Drag-and-drop** works only with `cat.pdf`/`cat.jpg`. Downloads are limited to 30s and 100MB, and file content cannot be verified without contacting support ([Dialogs](https://docs.qa.tech/test-features/dialog-handling), [Uploads](https://docs.qa.tech/test-features/file-uploads), [Downloads](https://docs.qa.tech/test-features/file-downloads)).
10. **Mobile**: emulators only (real devices "coming soon"); no camera, biometrics, NFC, Bluetooth or multi-touch; no Resume From; must be enabled per org ([Mobile](https://docs.qa.tech/test-features/mobile-app-testing)).
11. **UX rough edges**: no project-wide issue list; revision diffs shown as JSON with no restore button; the chat can only inspect runs it started itself; the weekly summary is fixed to Monday 06:00 CET ([Issues](https://docs.qa.tech/core-concepts/issues), [Revision History](https://docs.qa.tech/test-features/revision-history), [AI Chat](https://docs.qa.tech/core-concepts/ai-chat-assistant), [Notifications](https://docs.qa.tech/core-concepts/notifications)).
12. **Nondeterminism**, admitted by the vendor: "A browser agent is nondeterministic, so one failed attempt is weak evidence" ([Regression review](https://docs.qa.tech/regression-testing/regression-review-agent)). Their whole review layer exists to absorb this.
13. **Can't test what isn't built or reachable**, and PR testing depends on **preview environments**. Without them the review only runs after merge ([PR Testing](https://docs.qa.tech/pr-testing/overview)). Backend-only changes: "Requires UI access – can't test microservices without frontend" (same page). Hypothesis: this line predates API applications and may now be partly outdated.
14. **Docs and marketing disagree on mobile.** The pricing FAQ says "real-device support available through Amazon Device Farm" ([pricing](https://qa.tech/pricing)), but the docs list real devices as "Coming soon" ([Mobile](https://docs.qa.tech/test-features/mobile-app-testing)).
15. Enterprise basics are gated: SAML SSO is a plan feature, SSO is not enforced, there is no SCIM ([Org access](https://docs.qa.tech/configuration/organization-access)). Jira is Cloud-only, with no status/sprint filters ([Jira](https://docs.qa.tech/integrations/jira)).

### Third-party feedback
- **Product Hunt** (4.3 from 7 reviews; one reviewer is a QA.tech employee) ([PH reviews](https://www.producthunt.com/products/qa-tech/reviews)) [Third-party]:
  - "it seems that users' passwords are being stored in plain text". QA.tech staff replied that credentials appear in plain text because of network logs, console logs, browser state and LLM calls.
  - "it stopped me from execute TCs and force me to book the call" (trial gating).
  - "Adding integrations with tools would make it even more powerful."
- **The CTO Club review** (search snippet only, since the page returned 403) [Third-party]: cons are "Limited cross-browser testing beyond Chromium; Tests cannot be exported as code-based scripts; Teams may need time to adapt to autonomous testing workflows". The reviewer says they would "consider another solution if you need broader cross-browser coverage, performance testing, or ownership of exported test code" ([thectoclub.com](https://thectoclub.com/tools/qatech-review/)).
- **G2**: a search snippet reports 15 reviews averaging 4.9, praising ease of use and support. I could not verify this directly because of a 403 ([G2](https://www.g2.com/products/qa-tech/reviews)). [Third-party]
- **Hacker News**: low engagement. The Show HN got 9 points and the 1.0 post 12 points, and neither thread had substantive criticism. The CEO wrote in 2024 that "The tech is still very early, and a bit slow in some cases" ([HN 42117902](https://news.ycombinator.com/item?id=42117902), [HN 45513396](https://news.ycombinator.com/item?id=45513396)). [Third-party]
- **Reddit**: no threads found.

### Competitor-written comparisons [Competitor-written]
- TestSprite's comparison lists the cons as "No free tier (only 14-day trial)", "High starting price ($499/mo)", "Less focus on deep IDE integration" and "Relatively new company ecosystem". Pros: "Human-like exploratory testing", "Strong UX bug detection", "Multi-application flow support" ([TestSprite vs QA.tech](https://www.testsprite.com/use-cases/en/compare/testsprite-vs-qa-tech)). The IDE point is partly outdated, given that the MCP server and `qatech init` now exist.

### Inferred weaknesses (Hypotheses)
- **Hypothesis:** the cost per execution plus the setup-heavy POC makes QA.tech a poor fit for SMBs and agencies that want a one-off pre-launch check. That is Proov's opening, especially in MENA.
- **Hypothesis:** the reliance on Swedish-market features (BankID, Swedish SMS, default examples such as "always use Swedish addresses") points to a Nordic/EU customer base, with no Arabic/RTL focus at all.
- **Hypothesis:** because issue fingerprints are keyed by test case, the issue list measures "failing tests" more than "distinct bugs". The regression review mitigates this per run, but the cross-run issue model stays coarse.

---

## 7. What is great and worth copying (buildable specs)

Ranked by how much each would strengthen Proov's "verified bugs + go-live verdict" promise.

### 7.1 Structured verdict object per test or flow (Assessment Agent)
Copy from [Get run test case](https://docs.qa.tech/api-reference/runs/get-run-test-case).
- **Build:** after each flow run, a separate evaluator LLM call (not the actor) receives the goal, the success criteria, the step trace (actions plus screenshots), and filtered network and console logs fetched through tools. It returns JSON:
  - `verdict` (pass/fail/blocked)
  - `confidence` 0–100
  - `expected`, `actual`
  - `hypotheses[]`
  - `keyObservations[{stepIndex, text}]`
  - `issues[{severity: critical|major|minor, category: unexpected_behavior|network_error|data_mismatch|..., title, description}]`
  - `errorClass`: product | agent | platform | external
- **Rules:**
  - Every observation must cite a `[step:N]` that has a screenshot.
  - A network 4xx/5xx counts only if it explains a user-visible failure, which avoids the false-fail problem they fixed in [Apr 2026](https://qa.tech/changelog/2026-04-15-test-verdicts-you-can-trust).
  - Store the evaluator's reasoning separately from the actor's reasoning.

### 7.2 Review and rerun loop before anything is reported (regression review agent)
Copy from [Regression review agent](https://docs.qa.tech/regression-testing/regression-review-agent). This is the core of "only verified bugs".
- **Build:**
  1. Collect all non-passing flows and cluster them by shared upstream cause (dependency graph plus similar failing step or URL).
  2. Classify each cluster into the 7-cause taxonomy: product bug / outdated expectation / data-state / timing / agent mistake / environment / credentials-third-party. Use cross-run evidence, e.g. "login passed elsewhere, so this is not credentials".
  3. Pick a rerun strategy per cause: timing → rerun as-is; agent mistake → rerun on a stronger model; data clash → rerun isolated; blocked → rerun the upstream flow. Cap at 2 reruns per flow and 3 rounds.
  4. Promote to a "verified bug" only if it reproduces the same way twice (or once, with no history and a clear app failure plus evidence).
  5. Report flakes and blockers separately, and never as bugs.
- **Output:** a verdict enum (Proov: **Go / Go with fixes / No-go / Blocked**) plus a one-line headline, and sections for Issues, Setup blockers, Flaky (passed on retry), and Not verified.

### 7.3 Crawl → interaction graph → LLM-clustered "features" → coverage map
Copy from [Crawling](https://docs.qa.tech/core-concepts/crawling), [Features API](https://docs.qa.tech/api-reference/features/get-feature) and [Coverage changelog](https://qa.tech/changelog/2026-04-23-coverage-available-to-all-users).
- **Build:**
  - Store `Page{normalizedPath, description, screenshot}` and `Action{text, type, element, pagePath, entityId}` plus edges (`page --action--> page`, with depth).
  - Collapse repeated components into `Entity` nodes (e.g. a header cart button seen on 40 pages becomes 1 entity with `similarActionCount=40`).
  - Cluster actions into `Feature{name, description, pages[], actions[]}` with an LLM over embeddings.
  - Record a per-iteration `intentScore` when the crawl has a goal, and keep crawls inside allowed domains.
  - Show customers a **coverage map** with each feature marked tested / failed / not reached, and a "% of discovered features verified" number in the go-live report.

### 7.4 Built-in disposable inbox, SMS and TOTP
Copy from [Email Inbox](https://docs.qa.tech/test-features/email-inbox), [SMS](https://docs.qa.tech/test-features/sms-inbox) and [Auth](https://docs.qa.tech/best-practices/handle-auth).
- **Build:**
  - Run your own catch-all domain (e.g. `@inbox.proovqa.com`). Per run, generate `run-<id>@` addresses. The agent gets three tools: `wait_for_email(query, timeoutSec=180)` (filtered strictly by `to` and by `received_at >= run_start`), `click_email_link(query, linkDescription)` and `get_email_code(query)`. Give the agent a text summary rather than raw HTML. Show the inbox in the report.
  - Add a TOTP tool that takes an `otpauth://` URI.
  - Add SMS through a number-leasing provider; Proov should support **MENA countries**, where QA.tech supports only Sweden.
  - This is what makes URL-in signup and login flows possible with no customer setup.

### 7.5 Evidence pack per step, reproducible by a developer
Copy from [trace](https://docs.qa.tech/api-reference/runs/get-run-test-case-trace) and [logs](https://docs.qa.tech/api-reference/runs/get-run-test-case-logs).
- **Build:**
  - Each step stores `{index, startedAt, endedAt, reasoning, toolCalls[{name, args}], toolResult, screenshotUrl, pageUrl}`.
  - Each session stores a video plus console entries (level, message, source:line:col, relative time) and network entries (method, url, status where 0 means never completed, duration, errorText, header *names only*).
  - The UI needs a filterable network table ("only errors"), Copy-as-cURL with secrets masked, a durable deep link per bug, and the egress IP used.
  - The bug report should embed the 1–3 screenshots the evaluator cited.

### 7.6 Blockers become "Todos" for the customer, deduplicated by need
Copy from [Regression review agent § Blockers](https://docs.qa.tech/regression-testing/regression-review-agent) and the [homepage mock-up](https://qa.tech) ("agents can't sign in as an admin; 38 PRs affected; 12 blocked tests").
- **Build:** when a flow is blocked by something only the customer can fix (a login wall, CAPTCHA, a geo-block, missing test card details, a WAF 403), create one `Todo{need, affectedFlows[], occurrences, suggestedFix}` per distinct need. A matching open todo gets a new occurrence. The report shows "What we couldn't verify and why", each item with a one-click fix: for example, an inline form to add test credentials, then an automatic rerun of the blocked flows.

### 7.7 Bot identity and access kit
Copy from [Bot](https://docs.qa.tech/bot), [Cloudflare](https://docs.qa.tech/configuration/cloudflare-waf-turnstile) and the [POC checklist](https://docs.qa.tech/getting-started/poc-setup-checklist).
- **Build:**
  - A UA suffix `ProovBot/1.0 (+https://proovqa.com/bot)`.
  - Static egress IPs published at `/.well-known/proov-ips.json`, with PTR records to `bot.proovqa.com`.
  - Web Bot Auth signatures on top-level navigations, with a key directory at `/.well-known/http-message-signatures-directory`.
  - A bot page, plus per-platform guides (Cloudflare Free vs Enterprise, Vercel bypass secret).
  - A **"forward to IT" pre-filled email** generated in the UI when the agent detects a 403, 1020 or challenge page.
  - Detect Vercel or Cloudflare protection automatically and show tailored instructions instead of a generic error ([changelog](https://qa.tech/changelog/2026-04-16-new-onboarding)).

### 7.8 Device, locale and geo presets plus preference emulation
Copy from [Device Presets](https://docs.qa.tech/test-features/device-presets).
- **Build:** a preset is `{deviceType, viewport, userAgent, locale, timezone, browseFrom (country proxy), colorScheme, forcedColors, reducedMotion, customHeaders}`. Locale and timezone auto-follow `browseFrom` unless overridden. Proov should ship **default presets for the Arabic/RTL markets** (ar-SA, ar-AE, ar-EG with RTL checks: `dir` attribute, mirrored layout, Arabic numerals, currency formats). This is a clear gap in QA.tech. Warn that residential proxies can break payment hosts, as their docs do.

### 7.9 Issue lifecycle: fingerprint, occurrences, ignore and export
Copy from [Issues](https://docs.qa.tech/core-concepts/issues).
- **Build:**
  - `Issue{fingerprint, severity, status ACTIVE|IGNORED, firstSeen, lastSeen, occurrences[{runId, flowId, url, at}], helpUrl, tags}`.
  - Do better than QA.tech by fingerprinting on **(normalized URL path + failing step semantics + error signature)** rather than on the test case, so two bugs in one flow stay separate and one bug seen by several flows merges.
  - "Ignore" suppresses future raises.
  - Export to Jira/Linear/Trello with a title prefix `[PRV-123]` and a description template: summary, flow intent, steps, what went wrong, evaluator notes, evidence, link back.

### 7.10 Trust artifacts: graded audit card and signed evidence export
Copy from [Product Quality Audit](https://qa.tech/product-quality-audit) and [Export run test record](https://docs.qa.tech/api-reference/runs/export-run-test-record).
- **Build:**
  - The report header shows an overall letter grade and score (e.g. B+ 81/100), issue counts by severity, a "Critical flows" grade and a "Coverage" grade.
  - Offer a downloadable zip: README, per-flow steps with screenshots and video, raw logs, JUnit XML, and `manifest.json` with SHA-256 per file. The zip hash is shown in the UI and the zip contains no outbound links.
  - Proov can do this **instantly from a URL**, where QA.tech gates its audit behind a sales call.

### Also worth copying (lower priority for Proov's v1)
- **Agent cache**: reuse successful reasoning decisions keyed on visible page content, invalidated on significant change, never cached from failed runs, 30-day TTL ([Agent Cache](https://docs.qa.tech/core-concepts/agent-cache)). This cuts cost and time on reruns.
- **Agent-friendly surface**: an MCP server with read/write scopes and tool annotations, a CLI where every command has `--json` and exit code 1 on failure, and `init` that writes a Claude Code subagent and skill ([MCP](https://docs.qa.tech/integrations/mcp), [CLI](https://docs.qa.tech/cli/overview)).
- **PR review mechanics** (if Proov adds re-verification on deploys): one sticky comment edited in place, the hidden state marker `<!-- proov:state=... sha=... tests=n/m -->`, a check run as a merge gate, and a blast-radius × centrality × residual-coverage risk model that sets test depth ([PR Testing](https://docs.qa.tech/pr-testing/overview), [GitHub](https://docs.qa.tech/pr-testing/github)).
- **Session state reuse**: save a login once and resume many flows from it (cookies and storage, 6h TTL), with **session sync** for single-use refresh tokens ([Session sync](https://docs.qa.tech/core-concepts/session-sync)).
- **Spending limits that block runs** and failure-only notification routing ([changelog](https://qa.tech/changelog/2026-03-18-spending-limits-with-enforcement), [Notifications](https://docs.qa.tech/core-concepts/notifications)).
- **Default upload fixtures that label themselves** (each image prints its own resolution, so the screenshot shows which file was used) ([File Uploads](https://docs.qa.tech/test-features/file-uploads)).

---

## 8. Where Proov can win against QA.tech (positioning notes)

| Proov scope | QA.tech status |
|---|---|
| URL in, A–Z test, report with no setup | Not offered self-serve. POC with IT allowlisting and test accounts. Audit is sales-led |
| Crawl every page | Crawl is goal-focused and budgeted by depth; coverage map exists |
| Accessibility | axe-core, no contrast, no iframes, capped at 10 per session |
| Performance | None |
| Responsive | Yes, via device presets (max 1280×1024) |
| Security headers | None |
| Arabic / RTL | None |
| Payments | Stubs and sandboxes only; geo proxy breaks Stripe/Braintree |
| Verified bugs only | Strong: assessment agent plus review reruns, but applied to the customer's own test suite |
| Go-live verdict | Verified / Needs attention / Broken per test plan, and a PR approve/fail |
| Price transparency | Hidden since mid-2026; was $499–$2,499/mo |

---

## Sources (primary)
- Docs index: https://docs.qa.tech/llms.txt (all 170 pages read as `.md`)
- Marketing: https://qa.tech, https://qa.tech/pricing, https://qa.tech/about-us, https://qa.tech/product-quality-audit, https://qa.tech/compare, https://qa.tech/product/voice-testing, https://qa.tech/use-cases/localization-testing, https://qa.tech/use-cases/visual-regression-testing, https://qa.tech/use-cases/accessibility-testing, https://qa.tech/case-studies/how-upsales-replaced-320h-of-manual-testing-with-agents
- Changelog entries cited inline. Sitemap: https://qa.tech/sitemap.xml
- Pricing history: Wayback snapshots cited in §5
- Third-party: Hacker News (via the Algolia API), Product Hunt reviews, The CTO Club and G2 (search snippets only), ArcticStartup and Silicon Canals (funding)
- Competitor-written: TestSprite comparison page
