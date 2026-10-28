# Competitor: TestSprite (testsprite.com)

Research date: 2026-10-29. Read-only research: no account was created and no form was submitted.

Primary sources:
- Full docs dump: [docs.testsprite.com/llms-full.txt](https://docs.testsprite.com/llms-full.txt), about 13.3k lines covering the MCP Server, Web Portal and CLI. Downloaded 2026-10-29.
- [Pricing](https://www.testsprite.com/pricing) and [changelog](https://www.testsprite.com/changelog).
- The published MCP npm package `@testsprite/testsprite-mcp@0.0.47`, inspected with `npm pack --ignore-scripts` and never executed.
- GitHub: [TestSprite/testsprite-cli](https://github.com/TestSprite/testsprite-cli) and its issues, plus [TestSprite/Docs](https://github.com/TestSprite/Docs) issues.
- Third-party reviews, linked inline.

Labels:
- **Claim:** marketing that we could not verify.
- **Verified:** read from docs, a package or the API, with the source cited.
- **Hypothesis:** our own inference.

---

## 0. TL;DR

- **What it is.** An AI "verification layer for the agentic coding era." Three surfaces sit on one backend:
  1. An **MCP Server** inside Cursor, VS Code, Claude Code and others. Input is your codebase plus a PRD, and it can test localhost.
  2. A **Web Portal** where you give a URL, credentials and a PRD. It explores the app, builds a feature map, plans tests and runs them.
  3. An open-source **CLI** with installable "skills" so coding agents run a create → run → read failure → fix → rerun loop.

  All tests execute in TestSprite's cloud. UI tests are Python + Playwright. API tests are Python + `requests`/pytest.
- **Who it's for.** Developers and small teams shipping AI-generated code without QA. The vendor admits it is *not* built for enterprise QA ([vendor blog](https://www.testsprite.com/blog/what-do-users-say-about-testsprite)).
- **Moat-like strengths:**
  - Deep coding-agent integration: MCP, CLI skills for 8 agents, a JSON and exit-code contract, failure bundles and copyable fix prompts.
  - Breadth of login handling: credentials, a TestSprite-owned OTP inbox and phone, and human-recorded SSO sessions.
  - Strong API-testing machinery: discovery, dynamic variables, dependency chains, auto-cleanup and auto-auth.
  - PR gating on preview deploys.
- **Weaknesses that matter for Proov:**
  - It is functional E2E plus API only. There is no documented accessibility audit, performance or Core Web Vitals check, security-header check, broken-link crawl, RTL/Arabic or i18n testing, or cross-browser support.
  - The verdict comes from an LLM "AI judge". Reviewers report false positives.
  - Credit costs are opaque: there is no per-action price list, and reruns cost the same as fresh runs.
  - The MCP flow is fragile: it needs Node 22, Cursor's sandbox has to be changed, and users file tunnel errors.
  - Social proof is thin, and part of it looks coordinated.
- **Pricing:**

  | Plan | Price | Credits/month |
  |---|---|---|
  | Free | $0 | 150 |
  | Starter | $19 (first month $0) | 400 |
  | Standard | $39 | 800 |
  | Pro | $69 | 1,600 |
  | Enterprise | $199+ (10-seat minimum) | 5,000+ |

  Yearly billing saves 35%. Credit cost per action is **not published**.

---

## 1. What the product is and who it's for

**Company.**
- Seattle startup. Founders are Yunhao Jiao (CEO, ex-Amazon) and Rui Li ([GeekWire 2025](https://www.geekwire.com/2025/seattle-startup-testsprite-raises-6-7m-to-become-testing-backbone-for-ai-generated-code/)). A third co-founder, Xiangyi Shan, appears in [yespress](https://yespress.io/testsprite).
- Funding:
  - $1.5M pre-seed in 2024 ([GeekWire 2024](https://www.geekwire.com/2024/seattle-startup-testsprite-which-automates-testing-of-apis-and-web-apps-raises-1-5m/)).
  - $6.7M seed in Oct 2025, led by Trilogy Equity Partners, with Techstars, Baidu Ventures and others participating. Total is about $8.1M ([pulse2](https://pulse2.com/testsprite-6-7-million-seed-funding-closed-to-power-testing-for-ai-native-development), [Polsinelli](https://www.polsinelli.com/news/polsinelli-represents-testsprite-6-7-million-series-seed-financing)).

**Positioning** (from the [homepage](https://www.testsprite.com/) and [CLI overview](https://docs.testsprite.com/cli/getting-started/overview)):
- Tagline: "Agentic testing for every change you ship." The pitch is "Writing code got faster. Proving it works didn't."
- **Claim:** "~10 min from a URL to your first 50–100 end-to-end tests."
- **Claim:** "100,000+ developers… 50,000+ teams."
- **Claim:** The docs FAQ says "5000+ Enterprise Customers" and "SOC 2 Certification" ([FAQ](https://docs.testsprite.com/learn/faq)). No trust center, auditor or report date was found ([search](https://docs.testsprite.com/learn/faq.md)).
- **Claim:** Its own "CoderCup" benchmark ([github.com/TestSprite/CoderCup](https://github.com/TestSprite/CoderCup)) shows that a single AI-assisted change breaks 12–25% of passing features, and that a verification loop lifts "requirements met" from 42% to 92%.
- **Claim:** An older line, repeated across many SEO "use-case" pages: "boosting pass rates from 42% to 93% after just one iteration." No methodology is published.

**Audience**, verified from docs:
- [FAQ](https://docs.testsprite.com/learn/faq): "individual developers looking for self-serve testing and small development teams without dedicated QA resources."
- The [CLI overview](https://docs.testsprite.com/cli/getting-started/overview) lists the primary audience as "AI coding agents": Claude Code, Codex, Cursor, Cline, Antigravity, Windsurf and Copilot.

**Version timeline** (verified from the [changelog](https://www.testsprite.com/changelog) and npm):

| Date | Release |
|---|---|
| Jul 2025 | MCP package created (npm `time.created` 2025-07-13) |
| 2.0 (Jul 2025) | MCP-centric release |
| 2.1 (Feb–Mar 2026) | GitHub App, Test Modification Dashboard |
| 3.0.0 (Apr 24, 2026) | Exploration agent fleet, rebuilt backend testing, editable Feature Map, fixtures. **Claim:** "accuracy jumped nearly 40%" |
| Jun 11, 2026 | CLI open-sourced (npm created; current v0.15.0) |
| 3.1.0 (Jul 28, 2026) | Workspaces and roles, AI Chat, Environments, OTP sign-in |
| 3.2.0 (Oct 8, 2026) | Rebuilt GitHub triggers, Slack, Jira/Linear ticketing, SSO sign-in (beta), live run map |

3.0 was #1 Product of the Day on Product Hunt on May 22, 2026 ([PH](https://www.producthunt.com/products/testsprite/launches/testsprite-3-0)).

---

## 2. How it works end to end

### 2.1 Three surfaces, one backend

The [CLI overview](https://docs.testsprite.com/cli/getting-started/overview) gives this matrix:

| Capability | Web Portal | MCP Server | CLI |
|---|---|---|---|
| Create & run tests | yes | yes | yes |
| Visual dashboards | yes | — | — |
| Scheduling | yes | — | yes |
| localhost via tunnel | — | yes | yes (frontend only) |
| Agent-driven | — | yes | yes |
| Scriptable / CI | — | — | yes |
| Structured failure bundles | — | yes | yes |

### 2.2 MCP Server flow (codebase in, IDE out)

Sources: [MCP overview](https://docs.testsprite.com/mcp/getting-started/overview), [create tests for new project](https://docs.testsprite.com/mcp/core/create-tests-new-project), [tools reference](https://docs.testsprite.com/mcp/core/tools).

**Setup.**
- `npx @testsprite/testsprite-mcp@latest` with `API_KEY` in env. Node ≥ 22 is required.
- Supported: Cursor (one-click deeplink), Claude Code (`claude mcp add TestSprite --env API_KEY=… -- npx @testsprite/testsprite-mcp@latest`), VS Code, Windsurf, Trae (marketplace), Antigravity and Copilot.
- Cursor's default "Run in Sandbox" mode **breaks it**. Users must switch Auto-Run to "Ask Everytime" or "Run Everything" ([install docs](https://docs.testsprite.com/mcp/getting-started/installation)).

**User prompt.** "Help me test this project with TestSprite." The assistant then chains these 8 tools. The tool set was verified in the package bundle: `name: "testsprite_*"` registrations in `dist/index.js` of v0.0.47.

1. **`testsprite_bootstrap`** `{localPort, type: frontend|backend, projectPath, testScope: codebase|diff, pathname?}`
   - Detects the project type and checks that the app is listening on the port.
   - **Opens a browser "Testing Configuration" page** where the user picks:
     - Frontend or Backend.
     - Scope: whole codebase, or "Code Diff" (uncommitted git changes).
     - Test credentials. Frontend uses username/password. Backend uses Basic, Bearer, API-key or None.
     - App URL.
     - **PRD upload ("required. Even a draft or low-quality PRD is fine")** ([first test](https://docs.testsprite.com/mcp/getting-started/first-test)).
2. **`testsprite_generate_code_summary`**
   - **Verified from the package:** the *IDE's own LLM* writes this file. The tool returns `next_action` text: "AI assistant MUST generate code_summary.yaml for testsprite to use."
   - Content: tech stack, plus a list of features with descriptions and source files.
3. **`testsprite_generate_standardized_prd`**
   - Sends the uploaded PRD and the code summary to the TestSprite API, which returns a **"Normalized PRD"** (`standard_prd.json`).
   - Fields: `meta`, `product_overview`, `core_goals[]`, `key_features[]`, `user_flow_summary[]`, `validation_criteria[]`, `code_summary{tech_stack, features[{name, description, files}]}`.
   - **Claim:** "TestSprite invented this format."
   - In diff scope it merges the changes into the existing PRD.
4. **`testsprite_generate_frontend_test_plan`** `{projectPath, needLogin}` or **`testsprite_generate_backend_test_plan`** `{projectPath}`
   - Writes a JSON test plan. Each item has `id` (TC001…), `title`, `description`, `category` (functional, error handling, security, UI…), `priority` (High/Medium/Low) and `steps[{type: action|assertion, description}]`.
   - Diff-scope items add a `reason` such as "New feature in current diff".
5. **`testsprite_generate_code_and_execute`** `{projectName, projectPath, testIds[], additionalInstruction}`
   - Generates one Python file per test case, runs them in the cloud and writes results.
   - **Verified from the package:** the tool tells the IDE agent to run `node <mcp>/index.js generateCodeAndExecute` in a terminal.
   - The bundle contains a reverse-tunnel client (yamux/ws/socks dependencies; `TS_TUNNEL_*` env keys), which is how the cloud browser reaches `localhost`.
   - It also opens a **live progress dashboard** in the browser.
6. **`testsprite_open_test_result_dashboard`**
   - Reopens the dashboard to browse runs, watch video and edit steps in place.
   - Step edits include changing the interaction type (Click/Navigate/Input/Scroll/Assert), editing input values or timeouts, and picking a new element visually by clicking the page preview.
   - Regeneration can apply to "this step only" or "this and following steps" ([modify tests](https://docs.testsprite.com/mcp/core/modify-tests)).
7. **`testsprite_check_account_info`**
   - Returns name, email, plan and remaining credits. The MCP forces this as a first step ("STOP AND COMPLETE THIS STEP FIRST").
8. **Fix loop.** The user says "Please fix the codebase based on TestSprite testing results."
   - The IDE agent reads `testsprite_tests/tmp/test_results.json` and `tmp/report_prompt.json` (which holds the fix recommendations), patches the code and reruns.
   - Docs: "TestSprite provides the analysis and recommendations, while your IDE's AI assistant implements the actual fixes."

**Files written to the repo** under `testsprite_tests/`:
- `tmp/config.json`
- `tmp/code_summary.json` (or `.yaml`)
- `tmp/prd_files/`
- `tmp/report_prompt.json`
- `tmp/test_results.json`
- `standard_prd.json`
- `testsprite_frontend_test_plan.json`
- `TC0xx_*.py`
- `TestSprite_MCP_Test_Report.md`, `.html` and `.pdf`

Teams commit this folder so the GitHub App can rerun the tests ([MCP GitHub](https://docs.testsprite.com/mcp/integrations/github-integration)).

**Re-running and editing.**
- Edit a test case's `description` in the plan JSON, then prompt "Rerun the Xth test using testsprite_generate_code_and_execute". TestSprite regenerates that test.
- Delete `testsprite_tests/` for a full regeneration.
- Add cases by appending JSON in the same shape. This is also the "import tests from other tools" path ([add extra tests](https://docs.testsprite.com/mcp/core/add-extra-tests), [import](https://docs.testsprite.com/mcp/maintenance/migration-from-other-platforms)).

**Timing claims** ([new change](https://docs.testsprite.com/mcp/core/create-tests-new-feature)):

| Scope | Tests | Duration |
|---|---|---|
| Codebase | 20–50 | 10–20 min |
| Diff | 3–10 | 3–5 min |

**Deploy to production.** MCP tests can be "deployed" in the portal: select tests, enter a deployed URL, then schedule them ([deploy](https://docs.testsprite.com/mcp/core/deploy-to-production)).

### 2.3 Web Portal flow (URL in, the flow closest to Proov)

Sources: [overview](https://docs.testsprite.com/web-portal/getting-started/overview), [UI quickstart](https://docs.testsprite.com/web-portal/core/ui/quickstart), [testing lifecycle](https://docs.testsprite.com/web-portal/concepts/testing-lifecycle).

1. **New Project form**, in three steps:
   - **Basics:** type is Frontend UI or Backend API, plus URL and name.
   - **Access details:** sign-in method, or for API projects the base endpoint plus an API-doc upload.
   - **Extra Context:** PRD upload ("**strongly recommended**… the biggest lever on plan quality"), Extra Instructions such as "skip /admin", and Test Files (fixtures, beta).
2. **Explore (UI) or Discover (API).**
   - **UI:**
     - A "fleet" of parallel agents opens the live URL, identifies features (Sign Up, Dashboard, Checkout…) and walks each one: clicking, filling forms, signing in.
     - The Sources page shows a live browser stream and per-agent status (Starting → Logging in → Exploring → Done/Failed).
     - Takes about 3 minutes for an average app.
     - Features behind paywalls or plan gates are flagged. Unreached features fall back to "spec-based" cases from the PRD ([feature exploration](https://docs.testsprite.com/web-portal/core/ui/feature-exploration)).
   - **API:**
     - Parses OpenAPI, Swagger, Postman or free-form docs (md, PDF, text), then *probes the live API* to record real response shapes ("Probe response", "Raw call records").
     - Takes 30 s to 3 min.
     - The endpoint list is locked after project creation ([API discovery](https://docs.testsprite.com/web-portal/core/api/api-discovery)).
3. **Feature Map** (Test Coverage page).
   - A left-to-right graph: Project → Feature → Use Case → Test Cases. Each node is colored by its latest results (green, red, amber = blocked or mixed, blue = running, gray = never run).
   - Arrows show logical prerequisites between use cases.
   - Inline editing is staged (Save/Discard, Ctrl+Z). "Regenerate from sources" rebuilds it. The map exports to PNG ([coverage map](https://docs.testsprite.com/web-portal/core/working-with-test/coverage-map)).
4. **Plan Tests.**
   - You pick features, and the agent proposes cases in "Review proposed tests". Each case has a title, description, priority and a "Show flow" list of Action/Assertion steps.
   - You can untick, edit text, change priority and add custom rows in natural language.
   - **"Nothing runs during plan generation"** and "Nothing is added until you confirm" ([UI plan gen](https://docs.testsprite.com/web-portal/core/ui/ui-plan-gen)).
5. **Run all.**
   - Each case is turned into Python + Playwright, verified for well-formedness and run in a cloud sandbox: Playwright browser, sign in, per-step screenshots, full video.
   - A 20-test plan generates in about 1–3 min. A UI test runs in about 5–30 s ([UI test gen](https://docs.testsprite.com/web-portal/core/ui/ui-test-gen)).
   - Statuses: Planned → Queued → Running → Passed / Failed / **Blocked**.
6. **Review.**
   - Agent Actions View is a video tile per test that goes LIVE while running. List View is the table.
   - The test detail page shows steps with per-step HTML snapshots, video, code, and **Error / Cause / Fix** tabs.
   - The Run Report has a fix prompt and a PDF export ([test report](https://docs.testsprite.com/web-portal/results/test-report)).
7. **Iterate.**
   - Edit the description and Save & Run, or use the step editor (rewrite from a pivot step).
   - Batch-edit in Form or **YAML** mode, or ask AI Chat.
   - Auto-Heal applies on rerun ([managing test cases](https://docs.testsprite.com/web-portal/core/working-with-test/managing-test-cases)).
8. **Keep running.**
   - Schedules (hourly to monthly).
   - GitHub triggers on PR previews or branch pushes.
   - Slack notifications, Jira/Linear tickets, and the Insights page.

**Judging.** A UI run is "**judged against** the `What counts as a pass` field … not the steps". The Error tab may say "why the **AI judge** marked the run as not passing" ([UI rerun](https://docs.testsprite.com/web-portal/core/ui/ui-rerun), [step-by-step](https://docs.testsprite.com/web-portal/core/ui/ui-step-by-step)). The pass/fail verdict is partly LLM-judged. That is relevant to false positives.

### 2.4 CLI flow (agent loop)

Sources: [agent loop](https://docs.testsprite.com/cli/concepts/the-agent-loop), [agent integration](https://docs.testsprite.com/cli/core/agent-integration).

**Install and setup.**
- `npm i -g @testsprite/testsprite-cli` (Apache-2.0, [repo](https://github.com/TestSprite/testsprite-cli)).
- `testsprite setup --agent claude` stores the key and writes **skills** into the repo: `.claude/skills/testsprite-{verify,onboard,ci}/SKILL.md`. Equivalents exist for Cursor (`.cursor/rules/*.mdc`), Cline, Windsurf, Kiro, Antigravity, Copilot (`.github/instructions`) and Codex (managed section of `AGENTS.md`).

**The skills:**
- **`testsprite-verify`** ([source](https://github.com/TestSprite/testsprite-cli/blob/main/skills/testsprite-verify.skill.md)):
  - Before reporting a feature done, the agent must run at least one TestSprite test to a terminal verdict (`passed/failed/blocked/inconclusive`).
  - Unit tests and lint don't count. If it can't run one it must say "Treat this as unverified."
  - It resolves the project from `TESTSPRITE_PROJECT_ID`, then `.testsprite/config.json`, then a name match, then by asking.
  - It reads `git diff` to decide whether to rerun an existing test or author a new plan.
- **`testsprite-onboard`** seeds 8–15 tests and smoke-runs only 2–3 to save credits.
- **`testsprite-ci`** writes a GitHub Actions PR gate.

**Loop.**
- `test create --plan-from plan.json --run --wait --output json`. Exit 0 means passed.
- On exit 1: `test failure get <id> --out .testsprite/failure`, fix, then `test rerun <id> --wait`.

**Notable mechanics:**
- **Failure bundle.** Contents:
  - The failing step plus or minus one neighbor.
  - DOM snapshots *as text* ("your agent can read it without a vision model").
  - Test source at run time.
  - Root-cause hypothesis and recommended fix target.
  - For API tests, stdout and a Python traceback.

  All items share one `snapshotId`, and "the CLI never mixes data from two runs" ([key terms](https://docs.testsprite.com/cli/concepts/key-terms)).
- **Stable contract:**
  - `--output json` is additive-only.
  - A documented exit-code table: 0 pass, 1 fail, 3 auth, 4 not found, 5 validation, 6 conflict, 7 timeout, 10 transport, 11 rate limit, **12 insufficient credits**, 13 feature-gated.
  - Idempotency keys on create and run.
  - `--dry-run` returns canned responses ([exit codes](https://docs.testsprite.com/cli/reference/exit-codes)).
- **Plan generation:** `test plan generate` stages AI proposals and `test plan accept --only` creates them for free.
- **`test flaky <id> --runs 5`** replays without healing and scores stability.
- **`test diff <run-a> <run-b>`** compares verdicts and step flips.
- **Local apps:** `--local 3000` opens an automatic tunnel (frontend only). There is a limit of 5 tunnel bindings per user ([local apps](https://docs.testsprite.com/cli/core/local-apps)).
- **CI:**
  - `testsprite ci init github` writes the workflow. `testsprite ci run --target-url $PREVIEW_URL` runs a temporary environment `github-pr-N`.
  - Outputs: job summary, annotations, `--summary-file` and JUnit XML via `--report junit` ([CI/CD](https://docs.testsprite.com/cli/integrations/ci-cd)).

### 2.5 Logins and test data

**UI sign-in methods** ([UI auth](https://docs.testsprite.com/web-portal/core/ui/ui-authentication)):

| Method | How it works | Limits |
|---|---|---|
| Test account credentials | You provide username/password | Can't do OTP/2FA or social login |
| **OTP login, TestSprite-managed** | TestSprite registers an account with an **email address and phone number it owns**, receives the code and types it. Verify via Email, Phone, or Email + Phone | Fixed at project creation. One account per environment. Logins serialized. Not via tunnel |
| **SSO / "Sign in with Google"** | A **live browser opens in a modal**, the human logs in (up to about 15 min) and clicks "I've finished logging in". TestSprite captures cookies and localStorage and replays them | Session expires ("Log in again"). Needs a public URL. Feature-flagged |

Other login settings:
- **Reuse Login Session** with a reuse window in minutes.
- **Log in once per run**, forced on for OTP.
- **One account per environment.** Multiple roles or tenants means multiple environments.

**API auth (Auto-Auth)** ([auto-auth](https://docs.testsprite.com/web-portal/core/api/auto-auth)):
- One config per environment fetches a fresh token before every run. Methods are AWS Cognito refresh, OAuth refresh (beta), or username/password against a login endpoint with a body template and a JSONPath token path.
- Injection as Bearer, a custom header, or a cookie.
- **Test Login** button with structured errors.
- Health states: Verified, Pending, Failing (tests are *blocked* rather than run with an expired token), Disabled.
- Cognito 30-day expiry warning.
- Secrets are encrypted, never echoed and server-side only.
- Static credentials per endpoint through "Customize Header".

**Test data:**
- **Environments** carry the URL, auth and custom variables. Tests reference variables as `VAR_{KEY}` placeholders resolved at run time, so switching dev, staging and prod needs no regeneration ([environments](https://docs.testsprite.com/web-portal/setup/environments)).
- **Fixtures (beta):** CSV, JSON, PDF and image files attached to tests that hit upload fields.
- **API dynamic variables:** producer and consumer values, for example `user_id` from `POST /users` feeding `POST /orders`.
- **Dependency chains:** independent tests run in parallel and dependents wait. A consumer is **Blocked**, not Failed, if its producer fails.
- **Auto Cleanup:** after every run, DELETE calls are issued in reverse dependency order. A Cleanup tab lists "Cleaned up" versus "Might be orphaned" ([auto cleanup](https://docs.testsprite.com/web-portal/core/api/auto-cleanup)).

---

## 3. Feature inventory

**Inputs and understanding:**
- Inputs: URL, codebase via MCP, PRD in any format (README, spec, Jira stories), API docs (OpenAPI, Swagger, Postman, free text), and Figma designs or Linear/Jira tickets as sources through AI Chat ([AI chat](https://docs.testsprite.com/web-portal/ai-chat/overview)).
- Normalized PRD (MCP). Editable Feature Map (Portal).
- Parallel agent exploration of the live app. API discovery with live probing.
- Code-diff scope: test only what changed in git.
- Extra Instructions and domain hints. Custom DOM test-id attribute priority (`--test-id-attributes data-element,data-testid`).

**Planning:**
- AI test plan generation, grouped by use case.
- Categories:
  - UI: user journeys, forms and validation, visual states and responsive, stateful components, auth flows, UI error handling.
  - API: functional, contract and schema, error handling, auth, boundary and edge, data integrity, security probes (injection, XSS, CSRF, auth bypass) ([test types](https://docs.testsprite.com/mcp/concepts/test-type-lifecycle)).
- Review before generating: untick, edit, prioritize, add in natural language. Batch editor with Form and YAML modes. AI "Add Tests with AI" per feature (the ✨ sparkle).

**Generation:**
- UI tests are **Python + Playwright**, sync API with role/label selectors in portal examples. The MCP demo output uses absolute XPath and fixed `wait_for_timeout(3000)` ([MCP demo](https://docs.testsprite.com/learn/mcp-demo)).
- API tests are **Python + `requests` + pytest**. Integration chains are generated automatically.
- Each generated test is verified (well-formed, hits the right endpoint, has a real assertion) or marked Failed.
- The docs' "Playwright, Cypress, Jest" framework claim ([MCP overview](https://docs.testsprite.com/mcp/getting-started/overview)) is **not supported elsewhere**. The CLI accepts `--language python` only ([creating tests](https://docs.testsprite.com/cli/core/creating-tests)).

**Execution:**
- Cloud sandboxes, run in parallel. "Max tests per run" can be 10, 25, 50, 75, 100 or unlimited (default 50).
- Viewport presets: desktop, tablet and mobile. Docs: "Mobile presets narrow the page but don't emulate touch or a mobile browser. Bigger = more credits per run" ([run behavior](https://docs.testsprite.com/web-portal/setup/execution-settings)).
- "Always use planned steps" toggle. Otherwise an unedited case replays its last recorded steps.
- Local tunnel for MCP and CLI. Priority execution on Pro.
- Browser: only Chromium appears in the docs. No Firefox or WebKit is mentioned (keyword count 0 in the docs dump).

**Results and evidence:**
- Live run view: video tiles go LIVE, with a frame stream about 1/s. Step-by-step replay shows a per-step HTML snapshot plus full video.
- Error, Cause and Fix tabs, plus a copyable fix prompt per test, per run and per Insights group.
- API runs show the request and response, stdout, traceback, the Data Flow section and a Dynamic Variables tab.
- PDF report through browser print.

**Maintenance:**
- Auto-Heal for UI on rerun. In the Portal it is always on for plans that include it. In the CLI it can be disabled with `--no-auto-heal`.
- Healing strategies are documented: role/label-first selectors, deterministic waits, fixtures, environment hints, schema tightening.
- **Failure classification:** Product Bug, Test Fragility, Environment Issue, Contract Violation ([healing](https://docs.testsprite.com/mcp/concepts/healing-observability)).
- Flakiness detection: a "Flaky" badge appears if a test both passed and failed within the last 5 runs. `test flaky` scoring in the CLI.
- Version history per test case.

**Organization and ops:**
- Test Lists (cross-project, with per-project environment pins).
- Schedules: hourly, daily, weekly or monthly, with timezone (default LA time), email recipients, and **auto-pause after 10 consecutive runs with zero passes** ([schedules](https://docs.testsprite.com/web-portal/maintenance/monitoring)).
- Environments for dev, staging and prod.
- Insights:
  - Trends: pass rate, issues caught, "Fixed by agent", regressions.
  - Issues to Fix, clustered by root cause.
  - Use-case coverage (Covered / Planned / Gap).
  - Activity Log ([insights](https://docs.testsprite.com/web-portal/results/project-overview)).

**Integrations:**
- **GitHub:**
  - The App installs per workspace. Triggers fire on a "deployment finished" signal (a check, a workflow run, or a deploy-bot PR comment).
  - The target URL comes from a pattern with `{pr} {branch} {branch-slug} {sha} {short-sha}`. "Send Test Event" tests the setup.
  - Results post as a PR comment that updates in place, or as a commit check. Optional "Block PR until tests pass".
  - Activity is retained 30 days.
- **GitHub Actions** through the CLI (`ci init github`).
- **Export to GitHub:** pushes generated code to `testsprite_test_code/latest/` and `history/` on `main` ([GitHub integration](https://docs.testsprite.com/web-portal/integrations/github-integration)).
- **Slack:** a summary per run with an AI narrative, counts, up to 10 failing titles and up to 5 screenshots. There is no failures-only filter ([Slack](https://docs.testsprite.com/web-portal/integrations/slack-notifications)).
- **Jira and Linear:**
  - One-click or automatic bug filing.
  - **Dedup:** one ticket per failing test, and the same error signature groups tests onto one ticket (7-day window, up to 25 tests).
  - "Failed again" comments, a **recovery comment** when the test passes, and a max-new-tickets-per-run cap (default 20).
  - Secrets are redacted ([ticketing](https://docs.testsprite.com/web-portal/integrations/ticketing)).
- Deploy platforms: Vercel, Netlify, Render, Railway, Fly.io and Amplify. AWS Marketplace for Enterprise.

**Collaboration and administration:**
- Workspaces with Owner, Admin, Member and Viewer roles. Viewers are free, with caps of 10, 25, 50, 100 or unlimited by plan.
- Sharing is workspace-wide only, with no per-project permissions. Invite links are not emailed and expire in 7 days ([members](https://docs.testsprite.com/web-portal/admin/members-and-roles), [sharing](https://docs.testsprite.com/web-portal/admin/sharing)).
- API keys: 2 active per workspace, with optional expiry.
- AI Chat copilot: reads run instantly. Writes arrive as **approval cards** showing the exact payload, which you can correct by typing. Secrets are collected only through password fields ([approving actions](https://docs.testsprite.com/web-portal/ai-chat/approving-actions)).
- "Agent memory" per project, workspace or org, by plan ([pricing](https://www.testsprite.com/pricing)). It is not documented in the docs dump.

**Explicitly not supported or not documented:**
- Not supported: gRPC and JSON-RPC. GraphQL is best effort.
- Not documented:
  - Accessibility audit (WCAG/axe)
  - Performance (Lighthouse or Core Web Vitals)
  - Security-header scanning
  - Broken-link crawling
  - RTL, Arabic or locale testing
  - Visual regression diffing (one passing mention)
  - Real mobile devices

  Verified: a keyword count over the docs dump returned 0 for WCAG, axe, Lighthouse, Core Web Vitals, Arabic, RTL-as-feature, security header, HSTS and locale.

---

## 4. Report and output format in detail

### 4.1 MCP report (`TestSprite_MCP_Test_Report.md`, also HTML and PDF)

**Verified from the package.** The final Markdown report is **written by the user's IDE LLM**. After the run, the MCP returns an `llm.generate` instruction:

> "Your job is to make the report complete: put each test case under the correct requirement group … fill in all field placeholders … refer to a sample test report … write the completed version into TestSprite_MCP_Test_Report.md"

The template is `dist/assets/testsprite-mcp-test-report-template.md`. Report quality and accuracy therefore depend on the customer's coding agent. Hypothesis: this is a source of embellished "Analysis / Findings".

Structure ([MCP demo](https://docs.testsprite.com/learn/mcp-demo)):

1. **Document Metadata:** project, version, date, "Prepared by: TestSprite AI Team".
2. **Requirement Validation Summary.** For each requirement there is a description, then for each test:
   - Test ID and Test Name
   - Test Code (link to the `.py` file)
   - Test Error
   - Test Visualization and Result (dashboard link)
   - Status: ✅ Passed, ❌ Failed or ⚠️ Partial
   - Severity
   - Analysis / Findings (prose with a fix recommendation)
3. **Coverage & Matching Metrics:**
   - "73% of product requirements tested"
   - "56% of tests passed"
   - A table with columns Requirement | Total | Passed | Partial | Failed
4. **Key Gaps / Risks:** prose.

Example of a failed entry from the docs:

> TC002 Login failure with invalid credentials. Test Error: system redirects to Product Catalog instead of showing an error. Status: ❌ Failed. Severity: High. Analysis: "Fix the login error handling logic to display proper error messages…"

The machine-readable side is `tmp/test_results.json` plus `tmp/report_prompt.json`, which feeds the fix loop.

### 4.2 Portal Run Report ([test report](https://docs.testsprite.com/web-portal/results/test-report))

It is produced by an AI analysis pass after the run; the page shows "Analyzing your results" until it is done. Sections:

- Stat cards: Total API Tested or Base URL, Total Features, Total Test Cases.
- Pass-distribution donut: passed, failed, blocked.
- **Test Summary:** a plain-English narrative.
- **Fix prompt for your coding agent:** a Copy button. It lists every concrete problem and what to change, and is empty when nothing is actionable.
- **Issues found:** failed and blocked tests grouped by root cause.
- **What could be better** and **Recommendations**.
- **PDF via "Detailed Test Report"** (browser print):
  - Cover with tiles: Test Runs, Pass Rate, Issues, and "Saved By TestSprite", an estimate of engineering time saved.
  - Table of contents and Executive Summary.
  - Coverage tables.
  - Per failed or blocked test: status, priority, description, preview link, error/cause/fix and source code. Passing tests are not itemized.
  - Screenshot links expire after about a week.

### 4.3 Failed-test detail (UI) ([step-by-step](https://docs.testsprite.com/web-portal/core/ui/ui-step-by-step))

- Test Result block: PASSED, FAILED, BLOCKED or RUNNING.
- Steps list:
  - Each step has a number, a type, a plain-English description and a status color.
  - Action types: `click/fill/navigate/scroll/wait`. Assertion types: `visible/text/url/enabled`.
  - Clicking a step loads that moment's **HTML snapshot**.
  - The failed step is highlighted.
- Right pane: Preview (full video) and Code.
- **Error**: what went wrong, or why the AI judge failed it. **Cause**: AI diagnosis. **Fix**: AI suggestion, marked AI-generated.
- "Copy fix prompt" and "Create Bug Ticket".
- API failures add Stdout, Trace (Python traceback) and a request/response diff.

### 4.4 CLI failure summary ([quickstart](https://docs.testsprite.com/cli/getting-started/quickstart))

```
testId              test_3a9f21c7
status              failed
failureKind         assertion
snapshotId          snap_9b2c...
rootCauseHypothesis The "Place Order" button selector changed after the recent redesign.
recommendedFixTarget checkout.tsx line 42 — button aria-label
```

### 4.5 Other surfaces

- **PR comment:** "Test Run In Progress", updated in place to a pass/fail table with a link.
- **Slack card:** see §3.
- **Jira/Linear ticket:**
  - Title: `[TestSprite] Test failed: <name>`.
  - Body: project and test, execution id, a link to the run, probable cause, the error in a code block and a regression note. No screenshots are attached.

---

## 5. Pricing and plans

Verified from [pricing](https://www.testsprite.com/pricing) on 2026-10-29 and the vendor [credit blog](https://www.testsprite.com/blog/how-can-i-reduce-testsprite-credit-usage-and-testing-costs) (Jul 2026):

| | Free | Starter | Standard | Pro | Enterprise |
|---|---|---|---|---|---|
| Price/mo | $0 | $19 (first month $0) | $39 | $69 | $199+ (min 10 seats) |
| Credits/mo | 150 | 400 | 800 | 1,600 | 5,000+ (negotiated pools) |
| Environments | 1 | 1 | 3 | Unlimited | Unlimited |
| Run history | 30 d | 30 d | 90 d | Unlimited | Unlimited |
| Test lists | 1 | 5 | 10 | Unlimited | Unlimited |
| Schedules | — | 5 | 10 | Unlimited | Unlimited |
| GitHub PR auto-test | 1 repo | 3 repos | 5 repos | Unlimited | Unlimited |
| Agent model | Default | Default | Advanced | Most capable | Custom |
| Auto-heal / advanced backend | — | ✓ | ✓ | ✓ | ✓ |
| Jira/Linear | — | — | ✓ | ✓ | ✓ |
| AI memory | — | — | per project | workspace | org-wide |
| Other | Slack | Slack per docs | Slack | Slack, priority execution | SSO/SAML, SCIM, audit logs, single-tenant, IP allowlist/data residency, CSM+SLA, AWS Marketplace |

**Notes:**
- Yearly billing saves 35%.
- Docs: "Paid plans are billed per seat… every paid seat adds a monthly credit allowance."
- A Free workspace is the Owner plus Viewers only. Member and Admin seats need Starter or higher ([workspaces](https://docs.testsprite.com/web-portal/admin/workspaces)).
- Hypothesis: the listed $/mo is per paid seat.
- **Pricing page and docs disagree in two places:**
  - Slack: the page's Starter card doesn't list it, but the docs say "Slack notifications are available on every plan" ([Slack](https://docs.testsprite.com/web-portal/integrations/slack-notifications)).
  - Auto-heal: the page lists it from Starter up, but the CLI docs say it is "on by default for every frontend CLI rerun on every plan" ([rerun](https://docs.testsprite.com/cli/core/rerun-and-auto-heal)).
- **The pricing page shows no per-action credit costs.** The CLI docs say: "The API does not expose the per-run cost, so check `testsprite usage` before a large batch" ([key terms](https://docs.testsprite.com/cli/concepts/key-terms)).
- The vendor blog only says credits are consumed by "exploration agents… generate test cases, and execute tests", and that backend testing "consumes credits per endpoint called and per test generated".

**What costs or doesn't cost credits** (verified from docs):

| Charged | Free | Refused before any charge |
|---|---|---|
| A rerun, the same as a fresh run "whether or not auto-heal repairs anything" | Video playback | Tunnel preconditions |
| Larger viewports, which cost more | `test plan accept` | Origin mismatch for recorded sessions |
| `test plan generate`, per stage | Cancelled frontend runs, refunded "when possible" (backend never) | Cloud runs against a loopback env (recorded as Blocked) |
| Ctrl-C during `--wait`, which detaches: "the run keeps executing and billing" | | |

**History:** pricing has changed.
- [MakerStack, Mar 2026](https://makerstack.co/reviews/testsprite-review/) listed Starter at $69 and Standard at $229 per month.
- [toolsplorer](https://toolsplorer.com/tool/testsprite/) shows Standard at $69 in Jul 2026 and $39 in Oct 2026.
- The vendor blog (Jun 2026) admits "absence of trial options" for paid plans. The pricing page now shows "$0 first month" on Starter.

---

## 6. Weaknesses, complaints and limits

Evidence quality: **[H]** high means primary docs, code or issues. **[M]** medium means independent reviews. **[L]** low means competitor-written or likely-coordinated content.

**Coverage scope (the biggest gap versus Proov):**
- **[H]** Functional E2E and API only. No documented a11y, performance, security-header, SEO, broken-link, RTL/Arabic/i18n, cross-browser or real-device testing (§3). Mobile presets "don't emulate touch or a mobile browser".
- **[H]** API testing is REST-first. GraphQL is best effort and gRPC/JSON-RPC are unsupported. Backend endpoints come only from an uploaded doc ("no separate crawl or agent-exploration path"). The endpoint list is locked after creation ([project sources](https://docs.testsprite.com/web-portal/setup/project-sources)).
- **[M]** Locale: several dev.to reviews report US-centric date and currency assumptions (DD/MM read as MM/DD, `Rp 1.250.000` flagged invalid) causing about 10% false failures. These are [mipiarl](https://dev.to/mipiarl/i-tested-testsprite-on-a-real-project-heres-my-honest-dev-review-including-locale-surprises-h9) and [irfanxjoy](https://dev.to/irfanxjoy/testsprite-honest-review-ai-testing-agent-that-actually-works-with-caveats-for-non-us-devs-496p). Weight them cautiously; see the coordination note below.

**Accuracy and false positives:**
- **[M]** [MakerStack](https://makerstack.co/reviews/testsprite-review/) (7.4/10): "multiple users report false positives, so manual review of test results is still recommended." No rate is given.
- **[L]** [bug0](https://bug0.com/knowledge-base/testsprite-ai) is a competitor. It says the AI "sometimes flags working features as broken" on complex business logic and multi-step flows, is prompt-sensitive, and that auto-heal "struggles with major UI redesigns". No data is given.
- **[H]** Verdicts are partly from an "AI judge" against a free-text pass criterion. Spec-based cases for unexplored features have "selectors or button labels [that] may be wrong" ([UI plan gen](https://docs.testsprite.com/web-portal/core/ui/ui-plan-gen)).
- **[H]** "Generation isn't deterministic, so a retry often succeeds" ([endpoint tests](https://docs.testsprite.com/web-portal/core/api/endpoint-tests)).
- **[H]** The MCP report prose is written by the customer's coding agent (§4.1). Hypothesis: findings can be embellished, because there is no grounding check in the template step.
- **[H]** The MCP demo code uses absolute XPath (`html/body/div/header/div/a[3]`) and fixed 3 s sleeps. That is brittle, and contradicts their own best practices ([MCP demo](https://docs.testsprite.com/learn/mcp-demo)).
- **[H]** CLI issue [#620](https://github.com/TestSprite/testsprite-cli/issues/620): a Vercel preview behind Deployment Protection passes the preflight, "so every PR's run is charged against the Vercel login page". The reporter quotes TestSprite's own guide: tests "do not error"; they describe a page that isn't the app. The result is silent wrong verdicts plus charges.

**Credit burn and cost opacity:**
- **[H]** There is no per-action credit price. Reruns are full price. Bigger viewports cost more. A detached run keeps billing (§5).
- **[M]** MakerStack: "Credits get consumed with each test run, and multiple runs on complex apps can burn through allocations quickly." [aicoolies](https://aicoolies.com/reviews/testsprite-review) says the buying decision hinges on "monthly credit burn".
- **[M]** The mipiarl review asks for cost estimates before runs. Only `schedule create` prints estimated credits per run ([lists & schedules](https://docs.testsprite.com/cli/integrations/test-lists-and-schedules)).
- **Verdict on the brief's "false positives + credit burn" claim:** both are **confirmed as reported by independent reviewers, but unquantified**. No published false-positive rate exists. The credit opacity is verified in TestSprite's own docs.

**MCP and setup friction ([H], GitHub issues):**
- Node ≥ 22, which the package `engines` field confirms.
- Cursor's default sandbox breaks it.
- The local app must be running on a known port.
- A PRD upload is "required" in the MCP configuration page.
- Open issues on [TestSprite/Docs](https://github.com/TestSprite/Docs/issues):
  - [#36](https://github.com/TestSprite/Docs/issues/36): can't reach `localhost:3000`.
  - [#51](https://github.com/TestSprite/Docs/issues/51): tunnel 401 "Tunnel client not found" on WSL2.
  - [#44](https://github.com/TestSprite/Docs/issues/44): MCP disconnects with EOF. Closed; the fix is to delete folders and reinstall.
  - [#18](https://github.com/TestSprite/Docs/issues/18): a test running for 5 hours.
  - [#11](https://github.com/TestSprite/Docs/issues/11): "Invalid URL".
  - [#14](https://github.com/TestSprite/Docs/issues/14): cross-platform `open`.
- The troubleshooting docs' first advice is "delete `/testsprite_tests` and re-run".

**Platform and design limits ([H]):**
- Execution is cloud-only. Private targets need the tunnel, which is frontend-only and loopback-only (RFC1918 refused).
- Python is the only test language.
- No per-project permissions.
- OTP is locked at creation. SSO is feature-flagged and needs a public URL.
- Slack has no failures-only filter.
- Schedules default to Los Angeles time.
- The MCP server is **closed source (BUSL-1.1)**. The CLI is Apache-2.0.

**Docs and marketing hygiene ([H]):**
- MCP docs reference `TestSprite/run-action@v1`, which returns 404 on the public GitHub API. The org's actual repo is `testsprite-action`.
- The MCP overview claims Playwright/Cypress/Jest output, but all evidence shows Python Playwright only.
- Customer numbers don't match: "5000+ Enterprise Customers" in the FAQ, 35,000 users at the Oct 2025 seed, "100,000+ developers / 50,000+ teams" on the homepage.
- The SOC 2 claim has no trust center or report found.

**Social proof is thin, and some looks coordinated:**
- [G2](https://www.g2.com/products/testsprite/reviews): 3 reviews, profile marked inactive.
- Trustpilot: [0 reviews](https://www.trustpilot.com/review/testsprite.com) on 2026-10-29.
- Product Hunt [reviews](https://www.producthunt.com/products/testsprite/reviews): 4 reviews, all about a year old. The only asks are better reporting and scaling.
- **[L] Coordination signals:** the many dev.to "honest reviews" (late Apr to early May 2026) share near-identical titles and a locale theme. Two separate posts report the *same* "87 test cases" ([yanto/#ad](https://dev.to/yanto_666/testsprite-review-ai-powered-integration-testing-for-modern-web-apps-53gh), [mipiarl](https://dev.to/mipiarl/i-tested-testsprite-on-a-real-project-heres-my-honest-dev-review-including-locale-surprises-h9)). The yanto post is tagged #ad and was written from a same-day account.
- The CLI repo's 5.1k stars and heavy "[Hackathon]" issue traffic coincide with paid hackathons ($3,000 prize pool, Discord submissions; [S2](https://www.testsprite.com/hackathon-s2)). Hypothesis: the star count overstates organic adoption.
- No Reddit or HN discussion was reachable: reddit.com blocks fetches, and the HN search returned only vendor pages. [toolsplorer](https://toolsplorer.com/tool/testsprite/) aggregates 6 threads and scores Reddit sentiment 6.8/10, noting that "adoption remains limited".

**Vendor-admitted ([vendor blog, Jun 2026](https://www.testsprite.com/blog/what-do-users-say-about-testsprite)):**
- Users want richer, more granular reporting.
- No paid-plan trial.
- "Not built for enterprise QA operations."

---

## 7. What's great that Proov should copy (buildable specs, ranked by impact on Proov)

### 1. Agent-ready failure bundle and "fix prompt" per verified bug

**What TestSprite does.** One self-consistent bundle per failure, plus a copyable repo-oriented prompt at three levels: test, run, and root-cause group.

**Build for Proov.** For every verified bug, emit a `finding.json`. It is pinned to `scan_id` and `snapshot_id` and never mixes runs. Fields:

| Field | Content |
|---|---|
| `title`, `severity`, `category` | a11y, perf, security-headers, functional, RTL, payments… |
| `url`, `viewport`, `locale` | Where and how it was observed |
| `repro_steps[]` | Each step has action, selector (role/label first), value |
| `failing_step_index` | Plus the steps on each side |
| `dom_snapshot_text` | Trimmed outerHTML or accessibility tree around the target |
| Evidence | `screenshot_url` (with element bbox), `video_url`, console errors, failing network requests (method, url, status, response excerpt) |
| `expected` vs `actual` | |
| `root_cause_hypothesis` | |
| `recommended_fix_target` | When source maps or repo access exist, `file:line`; otherwise component or CSS selector |
| `verification` | How we confirmed it is real: re-run N times, a second agent, a deterministic check |

Render a "Copy fix prompt" button per finding and per report. The prompt template has: problem, evidence, where to look, acceptance check ("re-run Proov finding F-123"). Also add a **"Fix prompt for the whole report"** that lists all findings grouped by root cause.

### 2. MCP server plus CLI with a stable JSON/exit-code contract and installable agent skills

**What TestSprite does.** This is how it gets inside Cursor and Claude Code. It also writes `SKILL.md`, `.mdc` and `AGENTS.md` sections that tell the agent "don't claim done without a verdict".

**Build for Proov.**
- **MCP tools:**
  - `proov_scan_start({url, credentials_ref?, scope?: full|changed_paths, locales?: ['en','ar']})` returns `{scan_id}`.
  - `proov_scan_status({scan_id})`.
  - `proov_get_verdict({scan_id})` returns `go|no-go|go-with-risks` plus counts.
  - `proov_list_findings({scan_id, severity>=})`.
  - `proov_get_finding({id})` returns the bundle from #1.
  - `proov_rerun_finding({id})` to confirm a fix.
  - `proov_account()` for credits.

  Tool responses include a `next_action` hint, the same pattern TestSprite uses, to steer the agent.
- **CLI:** `proov scan <url> --wait --output json`. Exit codes: 0 go, 1 no-go, 7 timeout, 12 no credits. Add `--dry-run` with canned output and idempotency keys.
- **`proov agent install --target claude|cursor|codex`** writes a `proov-verify` skill. Rule: before reporting "ready to launch", run a Proov scan to a verdict, and if blocked say "unverified".

### 3. Login breadth: managed OTP inbox and phone, human-recorded SSO session, credentials, session reuse

A–Z testing dies at the login wall. Build three things:

- **(a) Credentials vault per environment.** Encrypted, never echoed, with a "Test Login" button that shows structured errors before the scan starts.
- **(b) Proov-owned inboxes and phone numbers** to complete email/SMS OTP signup and login automatically:
  - Email: an inbound mail domain with per-scan aliases and a webhook parser that extracts the code.
  - SMS: a virtual-number pool via a telecom API.
  - Serialize OTP logins per account.
- **(c) "Log in yourself once".** Stream a cloud browser (CDP screencast) into a modal. The user completes Google SSO or CAPTCHA, clicks "I'm done", and we persist cookies and localStorage as `storageState`. Add a reuse window and an expiry badge with "Log in again".

Add **one account per role** (admin vs user) so we can test authorization differences.

### 4. PRD → feature map → reviewable plan, with requirement coverage %

**Build for Proov.**
- Crawl and explore to build a feature map: feature → use case → planned checks.
- If the user uploads a PRD or README (optional), normalize it into a fixed schema: `product_overview`, `core_goals[]`, `key_features[]`, `user_flows[]`, `validation_criteria[]`. Merge it with the crawl.
- Show the plan **before spending credits**: users untick, edit and add checks in natural language.
- In the report, add "Requirement coverage: X% of stated requirements tested" and a table with Requirement | checks | passed | failed | blocked.
- This turns Proov's go-live verdict into "verified against *your* spec".

### 5. Root-cause clustering and dedup with New/Flaky badges

**What TestSprite does.** Its Issues to Fix queue has one row per root cause, using the same HTTP status and error signature.

**Build for Proov.**
- Cluster findings by a signature: normalized error message, endpoint plus status, component selector, CSS rule.
- Sort clusters: regressions first, then by size.
- Badges: `New` means it passed in the previous scan and fails now. `Flaky` means mixed outcomes in the last N scans.
- Ticket dedup: one ticket per signature within 7 days, a "failed again" comment, and a recovery comment when fixed.

### 6. Failure classification and honest statuses (core to "only verified bugs")

**What TestSprite does.**
- Classifies failures as product bug, test fragility, environment issue or contract violation.
- Keeps **Blocked ≠ Failed**.
- Refuses doomed runs before charging, for example a missing tunnel or an auth-origin mismatch.
- Auto-pauses schedules after 10 zero-pass runs.

**Build for Proov.**
- Every candidate issue gets `classification`. Only `product_bug` with ≥2 independent confirmations ships to the report. `environment` and `blocked` go to a separate "couldn't test" section with the reason, such as login failed or a Vercel protection wall.
- Pre-scan preflight: detect auth walls, Vercel/Netlify deployment protection, maintenance pages, geo-blocks and bot walls. Refuse with **no charge**. This fixes TestSprite's #620 hole.

### 7. Evidence replay: video, per-step DOM snapshots and live agent tiles

**Build for Proov.**
- Record every agent session with Playwright video plus trace.
- The UI shows a step list. Clicking a step loads that step's screenshot and HTML snapshot. The failed step is highlighted.
- A live "agents at work" grid streams a frame about once a second.
- Video is the proof that a bug is real: embed it in the report, the PR comment and the ticket.

### 8. GitHub PR gate on preview deployments

**Build for Proov.**
- A GitHub App listens for `deployment_status=success`, check runs, or a deploy-bot comment.
- Resolve the preview URL from the deployment, or from a pattern with `{pr} {branch} {branch-slug} {sha} {short-sha}`.
- Run a "changed pages + smoke" scan.
- Post one PR comment updated in place: in progress, then verdict plus a findings table plus links. Optionally set a required check to "Block merge on no-go".
- Add a "Send test event" button for setup. Skip draft and fork PRs by default.

### 9. localhost tunnel for pre-deploy testing

**Build for Proov.**
- `npx proov tunnel 3000` opens a reverse tunnel (WebSocket with yamux multiplexing) from our cloud browsers to the user's loopback port only.
- Block RFC1918 and link-local targets so it can't be used to pivot.
- Probe the port before charging. Close the tunnel on exit.
- Warn when a dev server (unbundled Vite) is too slow, and suggest a production build. TestSprite documents this pitfall.

### 10. Monitoring and notifications done right

**Build for Proov.**
- Scheduled re-scans: hourly to monthly, with explicit timezone selection. Don't default to LA time.
- Email and Slack summaries with an AI narrative, counts, top failing items and up to 5 screenshots. Add the **failures-only filter TestSprite lacks**.
- Auto-pause after N consecutive all-fail scans with a notice.
- Trends: pass rate, open issues, regressions, and fixed since last scan.

### Also worth considering

- **AI Chat with approval cards.** Reads are instant; writes show the exact payload; typing corrects it; secrets go only through password fields.
- **YAML batch editor** for plans.
- **PDF export** with an executive summary and a "time saved" tile.
- **API testing machinery:** OpenAPI discovery plus live probing, producer/consumer variables, dependency-ordered runs, auto-cleanup of created records, and a Cleanup tab showing "might be orphaned".
- **Auto-heal.** Lower priority for one-shot scans, but needed if we sell recurring monitoring.

---

## 8. Positioning gaps Proov can own

- **Breadth beyond functional E2E.** Proov covers accessibility, performance, responsive, security headers, Arabic/RTL and payments in one A–Z pass. TestSprite documents none of a11y, perf, headers or RTL.
- **"Only verified bugs" with published precision.** TestSprite has no published false-positive rate and uses an LLM judge. Proov can publish a confirmation methodology (multi-run plus independent re-verification) and a measured precision number.
- **Transparent cost.** Show the estimated credits or price before every scan. Don't charge for refused or blocked scans, or for re-verifying our own findings.
- **MENA/locale-correct by default.** Use Arabic, RTL, local date and currency formats, and local payment gateways. This targets the exact weakness reviewers flagged.
- **URL-first for non-developers.** TestSprite's strongest surface is IDE/CLI for developers. Its portal flow still needs project setup choices. Proov can be paste-a-URL, get a go-live verdict, and *also* ship an MCP for the developer path.

---

## 9. Evidence notes and gaps in this research

- **Not verified:**
  - The actual credit cost per action. It is not published, and we did not sign up.
  - Real false-positive rates.
  - Current Reddit threads (reddit.com is blocked for fetching) and YouTube comments (the YouTube page fetch returned only the title).
  - SOC 2 status.
- **Package inspection.** The MCP package `@testsprite/testsprite-mcp@0.0.47` (npm modified 2026-10-06, BUSL-1.1, about 19 MB unpacked) was downloaded with `npm pack --ignore-scripts` to scratch and inspected by grep only, never executed. Findings: 8 tools, `next_action` orchestration, an IDE-LLM-written code summary and report, and a bundled tunnel client.
- **Docs freshness.** The docs dump reflects TestSprite 3.2 (Oct 2026). Some tutorial videos predate 3.0.
