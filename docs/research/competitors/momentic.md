# Competitor research: Momentic (momentic.ai)

Research date: 2026-10-29. Read-only research: no account was created and no form was submitted.

Main sources: Momentic's docs, read in full from the machine-readable dump at [momentic.ai/docs/llms-full.txt](https://momentic.ai/docs/llms-full.txt) (the docs moved from docs.momentic.ai to [momentic.ai/docs](https://momentic.ai/docs) with a 301 redirect), the site dump at [momentic.ai/llms-full.txt](https://momentic.ai/llms-full.txt), the [pricing page](https://momentic.ai/pricing), the [Mo page](https://momentic.ai/mo), the [changelog](https://momentic.ai/docs/changelog), the blog, YouTube video descriptions, press coverage and third-party reviews.

Labels used in this file:
- **[Claim]**: vendor marketing or a vendor-reported number. It has not been independently verified.
- **[Docs]**: behaviour stated in Momentic's product documentation. This is the vendor's description, but it is specific and technical.
- **[Competitor-written]**: written by a company that sells a competing product.
- **[3rd-party]**: an independent or affiliate review site. These are not hands-on unless noted.
- **Hypothesis:** my own inference. It is not verified.

---

## TL;DR

- Momentic sells **two products under one brand**:
  1. **Momentic tests** are an AI-native E2E framework. Tests are plain-English YAML files (`*.test.yaml`) kept in your repo. The `momentic` and `momentic-mobile` CLIs run them locally or in CI, with AI locators, AI assertions, AI "act" goals, an intent-validated step cache, auto-heal, and failure classification and triage that can open repair PRs.
  2. **Mo**, launched 2026-09-28, is an "AI QA engineer". You give it a URL or a mobile build and a brief. It fans out to parallel agents, and a **separate reproducer agent must reproduce each functional bug** before it reaches the report. The report lists verdicts, coverage gaps, expected vs actual behaviour, repro steps and recordings, and can be exported for a coding agent.
- Momentic is **CLI-first and developer- and coding-agent-centric**. The cloud editor, cloud runs and Copilot are deprecated ([docs: Cloud deprecation](https://momentic.ai/docs/get-started/cloud-deprecation)).
- Web testing is **Chromium-family only**. Mobile testing uses **simulators and emulators only, with no physical devices** ([docs llms.txt](https://momentic.ai/docs/llms.txt), [Browsers](https://momentic.ai/docs/platforms/web/browsers)).
- The docs contain **no accessibility audits, no performance audits, no security-header checks and no RTL or i18n features**. Searches of the full docs dump for `wcag|axe|lighthouse|core web vitals|security header|rtl|arabic|right-to-left` returned no matches. This is the clearest gap for Proov.
- Pricing has three plans: Free ($0, 2,000 credits a month), Pay-as-you-go ($125 a month including 10,000 credits, then $0.01875 per credit) and Enterprise (custom, priced per test). Mo bills from a separate balance and new sign-ups get $250 in free credits ([pricing](https://momentic.ai/pricing), [Mo page](https://momentic.ai/mo)).

---

## 0. Company facts

| Fact | Value | Source |
|---|---|---|
| Founders | Wei-Wei Wu (CEO) and Jeff An | [Series A post](https://momentic.ai/blog/series-a), [TechCrunch 2025-11-24](https://techcrunch.com/2025/11/24/momentic-raises-15m-to-automate-software-testing/) |
| Accelerator | Y Combinator W24 | [blog: tool-based agents](https://momentic.ai/blog/tool-based-agents-for-e2e-testing) ("back in our YC W24 days") |
| Founded | 2023 [3rd-party] | [bouncewatch](https://bouncewatch.com/explore/startup/momentic-yc-w24) |
| Seed | $3.7M (2025-03-04) | [blog: seed round](https://momentic.ai/blog/seed-round) (title in the [blog index](https://momentic.ai/blog/llms.txt)) |
| Series A | $15M led by Standard Capital (2025-11-24), with Dropbox Ventures, YC, FCVC, Transpose Platform and Karman Ventures | [Series A post](https://momentic.ai/blog/series-a), [TechCrunch](https://techcrunch.com/2025/11/24/momentic-raises-15m-to-automate-software-testing/) |
| Total raised | About $18.7M (the sum of the two rounds; TechCrunch gives no total). Bug0 says "$19.2M" [Competitor-written, unverified] | as cited |
| Users | 2,600 users across customers (TechCrunch, Nov 2025) | [TechCrunch](https://techcrunch.com/2025/11/24/momentic-raises-15m-to-automate-software-testing/) |
| HQ | San Francisco ("Built in San Francisco", site footer) | [pricing page](https://momentic.ai/pricing) |
| Named customers [Claim] | Notion, Quora (Poe), Retool, Webflow, Xero, Bilt, GPTZero, CoverGo, Mutiny, Coframe, Runway, Pocus, Roo, Nuvo, Kibu, Best Parents. Mo beta: Notion, Glide, Superpower, Iris, Committee for Children, Boundless | [home](https://momentic.ai), [llms.txt](https://momentic.ai/llms.txt), [Mo launch](https://momentic.ai/blog/mo-launch), [SiliconANGLE](https://siliconangle.com/2026/09/28/momentic-debuts-mo-ai-agent-to-automate-software-testing-without-scripts/) |
| Scale [Claim] | "77,813 tests created / 70,607,819 test runs / 8,932,104 auto-heals / 117,010 bugs caught" (live counters on the site); "200 million steps … last month" and "2 billion steps since 2024" (Nov 2025) | [pricing page counters](https://momentic.ai/pricing), [Series A post](https://momentic.ai/blog/series-a) |

---

## 1. What it is and who it's for

**Positioning [Claim]:** "Momentic is an AI QA platform for web and mobile. Mo bug bashes your app from a URL and files findings with repro steps and evidence. Write tests in plain English and Momentic builds, runs, and helps maintain them as your app changes." ([llms.txt](https://momentic.ai/llms.txt))

**Who it's for [Docs/Claim]:**
- Engineering teams that ship many PRs, often with coding agents (Claude Code, Cursor, Codex, Devin) and often without a QA team. The site footer reads "Quality infrastructure for engineers & agents." The Mo FAQ asks "We have coding agents but no QA team. Is Mo for us? Yes." ([Mo page](https://momentic.ai/mo))
- Personas on the home page: developer experience, QA, product, and CTO or engineering leaders ([home](https://momentic.ai)).
- Stated non-goals [Docs]: "Do not use Momentic for: Unit tests. Load testing. Backend-only assertions that do not exercise a UI." ([llms.txt](https://momentic.ai/llms.txt))

**Two distinct products** ([docs: llms.txt agent instructions](https://momentic.ai/docs/llms.txt)):

| | Momentic tests (framework) | Mo (AI QA engineer) |
|---|---|---|
| Input | YAML tests in your repo | A brief (prompt) plus a URL or an uploaded mobile build |
| CLI | `momentic` (web), `momentic-mobile` | `qa` (npm package `qa`, not `mo`) |
| Output | Pass/fail per test, run viewer, JUnit/JSON/Allure reports, classification, repair PRs | A session report with verdicts, coverage gaps and reproduced bugs, exportable |
| Persistence | Tests live in Git | No test suite. "It does not write YAML test files" ([docs: AI-native testing](https://momentic.ai/docs/get-started/ai-native-testing)) |
| Billing | Credits (see §5) | A separate Mo balance: agent runtime, hosted runtime and inference ([Mo page](https://momentic.ai/mo)) |

**Strategic direction [Claim]:** CEO Wu, at the Mo launch: "Our bet is that there's no tests in the future" ([SiliconANGLE](https://siliconangle.com/2026/09/28/momentic-debuts-mo-ai-agent-to-automate-software-testing-without-scripts/)). The Mo launch post says: "Now you don't have to touch one ever again … No script to write. No test suite to maintain." ([blog: Mo launch](https://momentic.ai/blog/mo-launch)). The older Explore agent (`momentic ai explore` / `bugbash`) is now **deprecated or Legacy** in favour of Mo ([changelog Sept 2026](https://momentic.ai/docs/changelog), [docs: MCP](https://momentic.ai/docs/coding-agents/mcp-server)).

---

## 2. How it works end to end

### 2.1 Test creation (authoring)

Authoring paths currently documented:
1. **Coding agent with MCP and skills (the primary path).** `npx momentic install-mcp` registers a local stdio MCP server in Claude Code, Cursor, VS Code, Codex, OpenCode, Devin, Gemini CLI, Windsurf, Zed, Antigravity or Claude Desktop. `npx momentic skills` installs `SKILL.md` files (`momentic-test`, `momentic-spec`, `momentic-maintain`, `momentic-triage-quarantined-tests`, `mo-qa`) into `.claude/skills`, `.cursor/skills`, `.agents/skills` and similar folders. The agent writes the `.test.yaml`, runs it through MCP, reads the structured failure (failed step, screenshot, trace) and fixes its own test ([docs: MCP](https://momentic.ai/docs/coding-agents/mcp-server), [docs: skills](https://momentic.ai/docs/coding-agents/skills)).
   - MCP tools include `momentic_session_start`, `momentic_preview_step(s)`, `momentic_run_step`, `momentic_poll_runner`, `momentic_get_artifacts`, `momentic_list_runs`, `momentic_get_run`, `momentic_get_step_result`, `momentic_search_docs` and `momentic_session_terminate`. Long-running tool calls return a `stepRunnerId` after 30 s, which the agent polls ([docs: MCP](https://momentic.ai/docs/coding-agents/mcp-server), [changelog Aug 2026](https://momentic.ai/docs/changelog)).
   - `momentic-spec` is "tests-first": it writes the affected tests before the product change. There are recipes for generating tests from a PR diff or from a user story ([docs llms.txt](https://momentic.ai/docs/llms.txt)).
2. **Local visual editor**: `npx momentic app` or `npx momentic-mobile app`. It runs on Windows, macOS and Ubuntu with a live browser or device beside the step list. Editor features: drag-and-drop reorder, undo/redo, run full test, selected steps or "Run to here", **"Find using description"/AI-locate and click-to-locate** buttons, an Accessibility tree tab, console and network panels, before/after state, Vim-style keys, "Create module from steps", and settings written back to YAML ([docs: Local app](https://momentic.ai/docs/local-app), [changelog May–Jul 2026](https://momentic.ai/docs/changelog)). "Iterating in the editor is free" ([pricing](https://momentic.ai/pricing)).
3. **Hand-written YAML** with JSON Schemas for IDE autocomplete. `momentic lint` and `momentic check` validate files ([docs llms.txt: IDE lint](https://momentic.ai/docs/llms.txt)).
4. **Recorder**: the current docs have **no record-and-playback recorder**. The Playwright migration guide says: "The local editor and AI authoring cover what Codegen records; there is no recorder that emits Playwright-API code" ([docs: from Playwright](https://momentic.ai/docs/guides/migrate/from-playwright)). The April 2025 changelog line "Improved accuracy of recording on lengthy sites" suggests the old cloud editor had one. **Hypothesis:** it went away with the cloud editor deprecation.
5. **Deprecated**: the cloud editor, cloud-hosted runs (`momentic queue`) and "Momentic Copilot". Existing tests move into the repo with `npx momentic import` ([docs: Cloud deprecation](https://momentic.ai/docs/get-started/cloud-deprecation)).
6. **Setup wizard**: `npx @momentic/wizard@latest` goes from zero to a first passing test, and is marketed as "about two minutes" [Claim] ([changelog Apr 2026](https://momentic.ai/docs/changelog)).

### 2.2 Storage: YAML in the repo

- Tests are `*.test.yaml` and modules are `*.module.yaml`. Fields: `fileType: momentic/test/v2`, a stable kebab-case `id` that is unique per org (auto IDs look like `silver-river-lantern`), an optional `url`, `description`, `labels`, `retries`, `defaultEnv`, and `before` / `steps` / `after` arrays. "A test has no `name` field" ([docs: File format](https://momentic.ai/docs/core-concepts/file-format)).
- Project config lives in `momentic.config.yaml`: `environments`, `browser`, `ai`, `emulator`, `advanced`, `parallel`, `include`/`exclude` globs, `gitMainBranch`, protected branches, reporters and workspaces ([docs llms.txt: configuration](https://momentic.ai/docs/llms.txt)).
- The format is published ([V2 format reference](https://static.momentic.ai/v2-format-reference.md)). There is **no exporter** to Playwright. Enterprise customers can ask for a "one-time eject to open-source Playwright at contract termination". AI steps, the step cache, classification and auto-maintenance "have no equivalent in an open-source framework". Dashboard history, AI memory and step caches "stay behind" if you leave ([docs: Test portability](https://momentic.ai/docs/get-started/test-portability)).

Example test ([docs: File format](https://momentic.ai/docs/core-concepts/file-format)):
```yaml
fileType: momentic/test/v2
id: quiet-copper-orbit
url: https://shop.example.com
before:
  - module: ../modules/log-in.module.yaml # authenticate before the main steps
steps:
  - Add a "Gravity Blanket" to the cart and check out      # bare string = AI action
  - assert: The order confirmation page is shown
after:
  - Empty the cart # cleanup that runs even if the main steps fail
```

### 2.3 Running: local, hosted, CI

- **`momentic run`** runs tests by path, directory, name substring or `--labels`, with `--include`/`--exclude` regex filters. Results go to `./test-results`. `--upload-results` sends them to the dashboard ([docs: momentic run](https://momentic.ai/docs/cli-reference/momentic/commands/run)).
- **Parallelism**: `--parallel n|auto`, where `auto` uses a CPU-based count, or `cores*4-2` on hosted browsers. **Sharding** uses `--shard-index/--shard-count` and `momentic results merge` ([docs: Performance](https://momentic.ai/docs/running-tests/performance), [Hosted envs](https://momentic.ai/docs/running-tests/hosted-test-environments)).
- **Hosted browsers**: set `browser.remoteBrowser: true`. The CI machine runs the test workers and the browsers run on Momentic's "Browser Fleet" in regions `westus3` and `eastus2`. The plan caps concurrency at 5 on Free and 25 on PAYG ([pricing](https://momentic.ai/pricing)). The editor and MCP still use local Chromium ([docs: Hosted envs](https://momentic.ai/docs/running-tests/hosted-test-environments)).
- **Hosted mobile**: Android emulators and iOS simulators are provisioned per test as a fresh instance. App builds are uploaded as assets organised by **channel** (dev/staging/prod) and immutable **tag**, plus movable **aliases** such as `nightly`. `emulator.jurisdiction: us|eu|as` gives data residency ([docs: Hosted envs](https://momentic.ai/docs/running-tests/hosted-test-environments), [changelog Aug 2026](https://momentic.ai/docs/changelog)).
- **CI** guides exist for GitHub Actions, GitLab, CircleCI, Jenkins, Travis, Buildkite, Azure DevOps and custom setups. Use cases are a PR gate on critical flows, a preview-deploy smoke test and a nightly regression run ([docs llms.txt](https://momentic.ai/docs/llms.txt)). Scheduling of repo tests is left to your CI cron, since cloud suite schedules were deprecated ([docs: Cloud deprecation](https://momentic.ai/docs/get-started/cloud-deprecation)).
- **Local dev loop**: `--start "pnpm dev" --wait-on http-get://localhost:3000 --url-override … --ai-select` ([docs: momentic run](https://momentic.ai/docs/cli-reference/momentic/commands/run)).
- **AI test selection**: `--ai-select` reads the git diff plus a local import index (TS/JS only) and picks representative tests. It falls back to running everything after a 180 s timeout and has a `--ai-select-dry-run` mode. Vendor benchmark [Claim]: 97.35% precision and 98.86% recall at $0.022 per selection ([docs: AI test selection](https://momentic.ai/docs/ai/select)).
- **Snapshots**: `momentic snapshot` freezes a test with its modules, env and caches into a zip that `run --from-snapshot` replays ([changelog Jun 2026](https://momentic.ai/docs/changelog)).

### 2.4 How AI steps and assertions work

There are three building blocks ([docs: How Momentic works](https://momentic.ai/docs/get-started/how-momentic-works), [Steps](https://momentic.ai/docs/core-concepts/steps)):

| Block | Behaviour |
|---|---|
| **Preset step** | A fixed operation (click, type, navigate, assert, extract…). It may still use AI to resolve a natural-language target or judge an assertion |
| **AI action** (`act`) | A runtime agent decides the click/type sequence to reach a goal |
| **Module** | A reusable, parameterised sequence. "Modules can't call other modules" ([docs: Modules](https://momentic.ai/docs/core-concepts/modules)) |
| Control flow | `if` (no `else`) and `while` with `maxIterations` |
| Code | `javascript` (sandboxed Node with `faker`, `axios`, `moment`, `assert`, `email`, `sms`, `setVariable`, or `environment: browser`), and `appium`/`adb` on mobile |

**Targets** ([docs: Steps](https://momentic.ai/docs/core-concepts/steps), [Finding elements](https://momentic.ai/docs/core-concepts/finding-elements)): a target can be natural language (`click: Submit`), a CSS or XPath selector (`css:`), or coordinates (`coords: 120, 240`). Mobile targets are natural language or a percent pair (`"50%, 50%"`). Wrapping text in **single quotes** makes it a strict requirement, for example `the page named '{{ env.PAGE_NAME }}'`. Natural-language resolution uses text, appearance, accessibility attributes, structure and position. Visual cues are limited to the current viewport.

**Assertion family** ([docs: Writing assertions](https://momentic.ai/docs/core-concepts/writing-assertions), [assert](https://momentic.ai/docs/reference/commands/assert)):
- `assert` is an AI check against the **DOM, accessibility tree and a screenshot**. Guidance: keep it under 20 words and make it unambiguously true or false. The agent tolerates minor typos unless told otherwise.
- `assertVisually` judges from the screenshot only.
- `extract` pulls structured data with AI against a JSON schema and stores it with `saveAs`.
- The deterministic `checkElement*` family covers Visible/NotVisible/Exists/DoesNotExist/Enabled/Editable/Focused, plus Content, Attribute, Name (tag) and Style (computed CSS). There are also `checkPageContains` and `checkPageDoesNotContain`.
- **Soft assertions** (`softAssert`, `softAssertVisually`, `softCheckElement…`) record a FAIL and continue. They are web only and need `momentic@3.64+` ([docs: soft assertions](https://momentic.ai/docs/guides/use-cases/collect-independent-assertion-failures)).
- **Run assertions** (`runAssertions:` at the top of a test) are plain-English statements that must have been true *at some point* during the run, such as toasts or spinners. After the run, an AI agent evaluates them against **frames sampled from the run video**. They are web only and need ffmpeg ([docs: Writing assertions](https://momentic.ai/docs/core-concepts/writing-assertions)).
- `visualDiff` compares pixels against golden files. The default threshold is 0.1, and goldens can be stored in Git ([docs: visualDiff](https://momentic.ai/docs/reference/commands/visual-diff)).

**AI action v3** ([blog: tool-based agents, 2026-06-12](https://momentic.ai/blog/tool-based-agents-for-e2e-testing), [docs: act](https://momentic.ai/docs/reference/commands/act), [AI actions guide](https://momentic.ai/docs/guides/ai-actions/guide)):
- The lifecycle is **Execute → Replay → Heal**. The agent gets three tools: `execute_step`, which emits CLI-like commands such as `--step-type CLICK --description "…"`; `splice_generated_steps`, which assembles a replayable trajectory of cache IDs; and `finish`, which returns success, a message and an auto-generated postcondition.
- The trajectory is stored in the **cache, outside source control**. Version 1 stored it in YAML and that caused noisy diffs. Version 2 had no cache, which made it slow and nondeterministic.
- Optional `precondition` and `postcondition` fields are protected checks that the agent cannot edit. Since Aug 2026, "an independent reviewer judges the settled app state, the actions the harness recorded, and your goal". "The agent cannot pass its own step" ([changelog Aug 2026](https://momentic.ai/docs/changelog), [AI actions guide](https://momentic.ai/docs/guides/ai-actions/guide)).
- Conditional UI such as cookie banners is cached as an `If <condition>` branch with an optional else ([docs: Step caching](https://momentic.ai/docs/reliability/step-cache)).
- `cache: false` re-plans on every run. Goals must be bounded: "Click Load more up to 3 times, then stop."
- Canvas UIs are handled via visual x/y interaction ([docs: Finding elements](https://momentic.ai/docs/core-concepts/finding-elements)).

**Agents and versions** ([docs: Agents](https://momentic.ai/docs/ai/agents)): `locator` v5, `assertion` v5, `visual-assertion` v5, `text-extraction` v3, `failure-recovery` v2, `android-locator` v2 and `ios-locator` v2. Each agent can be pinned in `ai.agentConfig`, and deprecations are announced 90 days ahead. **V5 effort routing** sends each locator or assertion query to fast (1x credits), medium (2x) or extended (3x) effort, and the user cannot configure the level. Model providers are Anthropic, OpenAI, Google Vertex, xAI, Mistral, OpenRouter, AWS Bedrock and Azure, each with fallbacks ([docs: AI data use](https://momentic.ai/docs/account/ai-data-use)).

**Latency [Docs, historical, undated]:** a cached click takes about 250 ms. An uncached AI locate takes 4–8 s, an AI assertion 5–8 s, an AI action command 6–12 s, classification 20–30 s and an auto-heal of a section 30 s or more. In a login benchmark against Playwright, cached Momentic took 1,173 ms against Playwright's 961 ms for the steps alone, and a first run took 26,379 ms ([docs: Performance](https://momentic.ai/docs/running-tests/performance)).

### 2.5 Caching of AI-resolved locators (key engineering detail)

Sources: [docs: Step caching](https://momentic.ai/docs/reliability/step-cache), [blog: user intent (2026-06-01)](https://momentic.ai/blog/teaching-browser-agents-user-intent), [blog: Postgres→ClickHouse (2026-06-05)](https://momentic.ai/blog/postgres-to-clickhouse-migration).

- **What is cached:** after AI resolves an element, Momentic stores **a list of unique CSS selectors plus a DOM-node snapshot**. In the docs' words, it "stores more than one way to find its target: where the element sits on screen, what it looks like, what text it contains, and the accessibility and structural attributes around it". With V3+ locators it also caches contextual (related) elements.
- **Replay:** every stored selector is evaluated against the live page and the results are grouped by matched element. The element with the most selector matches is compared against the stored snapshot. If it is similar enough, the action runs with **no LLM call**. The snapshot comparison includes a Levenshtein-distance check, which can be turned off with `disableLdistCacheValidation` ([changelog Jul 2026](https://momentic.ai/docs/changelog)).
- **Intent validation (the important idea):** when the locator agent resolves an element, it also outputs (a) the **attributes it relied on** (text, colour, size, position, alt text…) and (b) the **related elements** it used ("the login button *above the sign-up button*"). On replay these become required conditions. If the prompt said "the blue button", the cache busts when the button is no longer blue. If it said "the add to cart button", a colour change does not bust it. The blog puts it as "we stopped asking 'does this look like the element we saw before?' and started asking 'does this element still match what the user meant?'" The best results came when "these classifications were the last thing generated, after the reasoning and the target element itself."
- **Cache key:** test ID, step ID, Momentic version, git branch and commit timestamp. Interpolated `{{ }}` values form part of the step's identity, so `Date.now()` causes a cache miss every run. Changing the step's description also invalidates it.
- **Branch isolation:** `main` keeps per-commit caches. A new branch seeds from its merge-base cache. On merge, the branch cache is combined into main. Non-main branches keep only the latest cache. A CLI version may only use caches from versions less than or equal to its own. Caches can optionally be isolated per environment.
- **When caches are saved:** only when a run passes and is eligible. CI runs are always eligible. Local runs are eligible on non-main, non-protected branches, or with `--save-cache`. Entries expire **14 days** after they were last saved.
- **Never cached:** AI check and AI extract results, steps with per-run variables, and steps where caching is disabled. Negative assertion results are not cached ([changelog Mar 2025](https://momentic.ai/docs/changelog)).
- **Noise control:** `browser.bannedAttributes` removes framework-generated attributes that change on every load. `importantAttributes` and `importantClasses` keep useful ones. Since Sept 2026, SVG reference IDs are normalised and source-location attributes like `Button.tsx:3016` are dropped from cached selectors.
- **Element checks with long timeouts:** polling replays from cache, but if the element is present with a stale cache, the check re-resolves with AI periodically, on a cadence that scales with the timeout.
- **UI:** the run viewer shows a **Cache** section per step: hit, miss, busted-before-use or no cache, with the reason. You can expand "Cached value" and click **Clear step cache** (branch-scoped, or global when run on main) ([docs: Results](https://momentic.ai/docs/running-tests/results)).
- **Scale [Claim]:** a cache hit rate above 95%. Cached steps average about 300 ms against more than 5 s uncached. The cache serves about 2M queries and about 20B entries per day at about 250 ms average resolution. In Feb 2026, "attribute-based invalidation flagged 1M potential flakes across 200M resolutions."
- **Memory** is a separate system. It stores past locator and assertion decisions per org, uses AI to pick the relevant entry, expires after 30 days of inactivity, and can include failed results ([docs: Memory](https://momentic.ai/docs/ai/memory)).

### 2.6 Auto-healing: an escalation ladder

Source: [docs: AI test maintenance](https://momentic.ai/docs/reliability/auto-maintenance).

1. **Locator auto-healing**: a stale cache is re-resolved from the natural-language description. "Smart waiting" waits for navigation, requests and DOM changes to settle; the default timeout is 5 s. The current run only; the test is never edited.
2. **Failure recovery** (`ai.failureRecovery: true`, CI only): the agent generates temporary steps, for example to close a cookie banner or wait out a transition, then retries the failed preset step. It is limited to 3 recoveries per run. It does not hide 5xx responses, CAPTCHAs, crashes, configuration errors or product regressions. The run is badged **Recovered**. Recovered steps bill as AI steps.
3. **Classification** (in-flow with `ai.classification: true`, or `momentic ai classify`). After retries are exhausted, the classifier reads the failed step, screenshots, errors, past runs and git context. It returns a category, reasoning, confidence and recoverability, and each category maps to an action: heal, warn or fail. `overrideExitCode: true` lets heal and warn failures exit 0 ([docs: in-flow classification](https://momentic.ai/docs/guides/auto-heal/in-flow-classification)).
4. **Triage / permanent healing** (`momentic ai triage test-results`): this "Re-executes candidate fixes in a live browser", groups failures by shared fix, and delivers the fix as a PR, a draft PR, a direct commit (except on main), a patch or nothing. **AI routing** decides per cause whether to commit to the branch under test or open a separate PR against main assigned to the owner, and references an existing fix PR if there is one. A "Heal timeline" records orchestrator reasoning and the subagents' before/after screenshots. The outcome can also be **"No test change"**, which it treats as a success. Triage never weakens assertions; the docs example shows it restoring the missing login steps instead ([docs: auto-maintenance](https://momentic.ai/docs/reliability/auto-maintenance)).
5. **Circuit breaker:** if a run group has 20 or more failures and 50% or more of its tests failed, triage is skipped as "a single outage, not many separate bugs".
6. **Quarantine**: flaky tests keep running but do not fail CI. Rules can trigger on pass rate, failure count, flake rate, recovery count or recovery rate. There is a board with classification filters, plus Slack routing per rule ([docs: quarantine CLI](https://momentic.ai/docs/cli-reference/momentic/commands/quarantine)).

Classification categories ([docs: momentic ai](https://momentic.ai/docs/cli-reference/momentic/commands/ai)): `NO_FAILURE`, `APPLICATION_CHANGE` (the test is out of date), `BUG`, `TEST_AUTHORSHIP` (the test can be fixed while keeping its intent; timeouts excluded), `TEST_SETUP` (missing data or credentials), `INFRA` (outage, slow loads), `MOMENTIC_ISSUE` (its own cache, locator or hallucination errors), `OTHER`. Since Aug 2026, "a product defect that only the test environment reveals" is separated from an environment failure.

### 2.7 Knowledge base and runtime skills

- **Knowledge base** ([docs](https://momentic.ai/docs/ai/knowledge-base)) has three types:
  - **Terminology**: canonical term, definition and examples.
  - **Agent rule**: a binding instruction targeted at one agent (locator, classifier, heal subagent, test selection…).
  - **Flow**: intent, steps and success state.
  - There are also read-only generated "Code insight" entries.
- Scope can be org, app, environment or test. Bulk upload takes JSON or CSV of up to 200 rows, validated all-or-nothing. A **Suggestions** tab holds candidates auto-captured from sessions for approve or reject. Each entry has a **trust score of 0–100**: system entries rank above manual ones, which rank above auto ones, and conflicts resolve to the higher-trust entry. Retrieval is semantic. Agents must **cite entries** in their reasoning. Each entry has version history and a **Usage tab** listing the runs that cited it.
- **Runtime agent skills**: `.momentic/skills/**/SKILL.md` committed to the repo, with frontmatter targeting the `triage`, `result-classification` or `explore` agents ([docs: runtime skills](https://momentic.ai/docs/ai/skills)).

### 2.8 Logins, email and SMS OTP

- **Username/password**: type steps with `{{ env.X }}` secrets ([docs: Authentication](https://momentic.ai/docs/core-concepts/authentication)).
- **Auth reuse**: an auth module with `autoAuth: true` caches cookies, localStorage and IndexedDB (not sessionStorage) under a cache key and TTL. Tests can also use `authSave`/`authLoad` with Playwright storage-state files. Advice from the docs: end the module with a check that proves you are logged in ([docs: Modules](https://momentic.ai/docs/core-concepts/modules), [Common problems](https://momentic.ai/docs/account/common-problems)).
- **Email** ([docs: Email](https://momentic.ai/docs/integrations/email)): permanent inboxes `@usemomentic.com` / `@gomomentic.com` with unlimited `+suffix` isolation, plus **ephemeral inboxes via `email.create()`**, deleted after 24 h. The API is `email.fetchLatest({inbox, afterDate, timeout})`, which polls, and `email.fetchAll`, inside JavaScript steps. A regex extracts the 6-digit code or magic link, and `setVariable` passes it to a later `type`/`navigate`. Outbound mail to external addresses needs Momentic to allowlist them. Inconsistency: one guide still says to "[Request one](mailto:support@momentic.ai)" for an inbox ([docs: email OTP](https://momentic.ai/docs/guides/auth/email-otp)), while the integration page says to self-provision in Settings.
- **SMS** ([docs: SMS](https://momentic.ai/docs/integrations/sms)): Momentic-provisioned numbers with `sms.send` and `sms.fetchLatest`, plus **`sms.lease()`**. A lease gives one test exclusive use of a number from the org pool during parallel runs. Release happens automatically through CLI cleanup, with a server-side TTL sweep (default 5 min, max 1 h) as backup. When the pool is exhausted, a test waits up to `timeoutMs` and then throws a clear error. The Free plan has 0 numbers, PAYG has 5 and Enterprise is unlimited ([pricing](https://momentic.ai/pricing)).
- **TOTP**: the `otpauth` library in a JS step ([docs llms.txt](https://momentic.ai/docs/llms.txt)).
- **Limits**: "Avoid using Momentic tests to log in with SSO" because of Google/GitHub bot detection. The workaround is saved auth state ([docs: Authentication](https://momentic.ai/docs/core-concepts/authentication)). **CAPTCHA solving was removed**; the `captcha` command now fails the test ([docs: captcha](https://momentic.ai/docs/reference/commands/captcha)). For WAFs, allowlist the egress IPs or use Vercel/Cloudflare bypass integrations.

### 2.9 Environments, variables and secrets

`environments[]` in `momentic.config.yaml` hold `name`, `baseUrl`, `envVariables`, `envFile`, `inheritFromShell` and a proxy. Selection is `--env` first, then the test's `defaultEnv`, with **no fallback**. Base URL precedence is `--url-override`, then the test's `url`, then `env.BASE_URL`. Secrets come from `.env` files or CI secrets through dotenvx interpolation. Data-driven tests take `parameters:` plus `--input-csv`, one run per row. `faker` is preloaded ([docs: Environments](https://momentic.ai/docs/configuration/environments), [parametrized runs](https://momentic.ai/docs/guides/data-driven-tests/parametrized-runs)).

### 2.10 How Mo explores and reports bugs

Sources: [docs: Mo](https://momentic.ai/docs/mo/index), [sessions](https://momentic.ai/docs/mo/sessions), [brief](https://momentic.ai/docs/mo/brief), [reports](https://momentic.ai/docs/mo/reports), [triage](https://momentic.ai/docs/mo/triage), [use cases](https://momentic.ai/docs/mo/use-cases), [GitHub](https://momentic.ai/docs/mo/integrations/github), [Mo page](https://momentic.ai/mo).

- **Start a session** in one of four ways:
  - the web composer;
  - `qa start "<brief>"` or `qa <url>`;
  - a GitHub PR comment (`@momentic-ai please test checkout on https://preview… Do not submit an order.`) or a PR label;
  - a cron **schedule** (name, prompt, cron, timezone, env, effort, max concurrent agents, "Run now").
- **Brief template** (recommended): target URL, scope, expected behaviour (including intended behaviour that looks like a bug), accounts and roles, test-data rules, and **prohibited actions** (payments, deletes, outbound email). The brief can be an attached spec or plan, or come from an MCP-readable Confluence or Linear page. **Mo asks clarifying questions before it starts**, and the clarification time is not billed against the testing budget.
- **Effort** (testing-time budgets): low about 15 min (most PRs), medium about 30 min (the default), high about 1 h and max about 2 h (a whole app). At high and max, Mo splits the request into areas, each with its own coordinating sub-agent. At the deadline, in-flight reproductions are allowed to finish and Mo reports what it left unfinished.
- **Agent roles**:

| Role | Job |
|---|---|
| Session agent | Plans coverage, dispatches agents, reads their reports, **de-duplicates bugs** and answers the user |
| Explore agent | Maps an area. It may suspect a bug but never confirms one |
| Bug bash agent | Checks flows in its own browser |
| **Bug reproducer agent** | Re-walks one suspected bug **from a clean start in a separate browser or device**, with equivalent test data. Unreproduced bugs are not filed as confirmed |

- Every sub-agent has its own hosted browser, simulator or emulator, and the vendor claims "100s of agents" [Claim]. For OTP or MFA logins, Mo signs in once, saves the auth state in the sandbox, and passes it to the sub-agents.
- **Interaction speed** `human` adds 250 ms between steps and 60 ms per keystroke. `--size large` and `--webgl` are available for heavy apps.
- **Context Mo reads**: read-only checkouts of connected GitHub repos (diff windows such as "commits merged in the last 24 hours", `--pr owner/repo#412`, `--patch`), Momentic environments (`BASE_URL` plus sensitive variables shown as lock chips), uploaded files, MCP servers, Vercel (it creates a protection-bypass secret) and Cloudflare (it creates a WAF skip rule). `qa tunnel start localhost:3000 api.internal:8080` reaches local or private apps. Preview URLs are discovered automatically from Vercel, Cloudflare Pages or Netlify, with retries for up to 10 min.
- **Status machine**: `running`, `waiting_on_agents`, `checking`, `needs_you` (with `blockerReason`), `blocked` (`access_blocked`, `login_required` or `quota_exceeded`), `ready`, `sleeping`, `cancelled` or `failed`. Bugs stream in while the session runs, and users can steer mid-run with `qa send` ([docs: qa status](https://momentic.ai/docs/cli-reference/mo/commands/status)).
- **GitHub "Mo" check**: it passes only if the root agent marked the task complete with no bugs, no static findings and no pending questions. Bugs fail the check. Static findings or incomplete work give a neutral result. The PR review includes up to 3 verified-flow recordings and a **"Copy for your coding agent"** button ([docs: Mo GitHub](https://momentic.ai/docs/mo/integrations/github)).
- **Fix → recheck loop**: `qa report` exports the findings, a coding agent fixes them, and `qa send "<bug> is deployed, rerun the original reproduction"` asks Mo to recheck. The new report is exported to a fresh directory and compared with `verdicts.json` ([docs: Mo use cases](https://momentic.ai/docs/mo/use-cases)).
- **Limits [Docs]**: one target per session (web, iOS and Android need three sessions). OS dialogs, print and `mailto:` links block verification. Mo does not start your app from the repo. "A report with no bugs does not prove Mo tested every requested flow."
- **Vendor eval claims [Claim]**: "Mo found 3.8x more bugs than Codex with Playwright MCP, 9x more bugs per hour, at half the cost per bug. Across the beta, Mo ran 1,100+ bug bashes and caught 3,500 verified bugs" ([YouTube: Introducing Mo](https://www.youtube.com/watch?v=5RMQVtk-ayE)). "One session ran 116 agents against a single app and returned 27 bugs" ([blog: token efficient](https://momentic.ai/blog/testing-must-be-token-efficient), [Mo page](https://momentic.ai/mo)).

---

## 3. Full feature list

| Area | Features (source) |
|---|---|
| **Authoring** | Local visual editor for web and mobile (drag/drop, undo/redo, run selected or to here, AI-locate, click-to-locate, Vim keys, create module from steps, Monaco JS editor with typed globals); MCP server for coding agents; coding-agent skills (`momentic-test`, `-spec`, `-maintain`, `-triage-quarantined-tests`, `mo-qa`); YAML with JSON-schema IDE lint; `momentic lint` and `check`; setup wizard; `import` from the deprecated cloud; migration guides from Playwright, Cypress, Selenium/Appium and Maestro ([Local app](https://momentic.ai/docs/local-app), [MCP](https://momentic.ai/docs/coding-agents/mcp-server), [llms.txt](https://momentic.ai/docs/llms.txt)) |
| **AI steps** | `act` (AI action v3 with pre/postconditions, cache control and conditional branches); `assert`; `assertVisually`; `extract` (JSON schema); natural-language locators; memory; knowledge base; runtime skills ([commands](https://momentic.ai/docs/reference/commands/index)) |
| **Web step types** | Mouse: click, doubleClick, rightClick, hover, focus, blur, dragAndDrop, mouseDrag. Keyboard: type/fill, press, keyDown/Up, copy, paste, select. Form: fileUpload. Scroll in four directions. Navigation: navigate, newTab, switchTab, closeTab, goBack/Forward, refresh, wait, waitForUrl, waitForUrlNotToMatch. Checks: checkPageContains/DoesNotContain, checkElement family, visualDiff. Network: mock, removeRouteMock, header, request, graphqlRequest, recordRequests, getRecordedRequests, registerRequestListener, awaitListener. State: cookie, localStorage, authSave, authLoad, dialog, offline/online. Code: javascript. Control: if, while, module. Legacy captcha (fails) ([web commands](https://momentic.ai/docs/reference/commands/index)) |
| **Mobile step types** | tap, type, swipe, scrollTo, dragAndDrop, press (device button), pressKey, rotate, toggleSettings (Android), openNotifications, openApp, killApp, installApp, uninstallApp, checkScreenContains, checkElement family, visualDiff, request, javascript, adb, appium, addFile, **setCamera/clearCamera (video as camera feed)**, **setMicrophone/clearMicrophone**, wait, if, module, debugState; geolocation mocking ([mobile commands](https://momentic.ai/docs/reference/mobile-commands/index)) |
| **Reuse and data** | Modules with typed parameters, enums, defaults, default retries and caching (key and TTL); auth modules; variables via `{{ env.X }}`; `saveAs`; environments; `.env` files; CSV data-driven runs; faker ([Modules](https://momentic.ai/docs/core-concepts/modules), [Variables](https://momentic.ai/docs/core-concepts/variables)) |
| **Suites and organisation** | Directories, labels, include/exclude globs, workspaces (several projects in one repo), `momentic list --changed`. There are no cloud "suites" any more; CI selection replaces them ([Test organization](https://momentic.ai/docs/best-practices/test-organization)) |
| **Scheduling** | Repo tests use your CI cron. Mo has built-in cron schedules ([Mo sessions](https://momentic.ai/docs/mo/sessions)) |
| **Parallelism** | `--parallel`, `auto`, sharding, hosted browser concurrency (5/25/custom), mobile 1 or 5+5 ([pricing](https://momentic.ai/pricing)) |
| **Retries and flakes** | Per-step, per-test and per-module retries; failure recovery; quarantine plus rules; flake-rate analytics; classification ([auto-maintenance](https://momentic.ai/docs/reliability/auto-maintenance)) |
| **Evidence** | Per-step screenshots; video (`--video on-fail` by default); trace (DOM, network, console), always captured on failure; auto-heal traces; AI reasoning; a Resources tab (CPU); mobile logcat and syslog ([Results](https://momentic.ai/docs/running-tests/results)) |
| **Network** | Route mocking, request recording and assertions, custom headers, offline mode, proxy ([request mocking](https://momentic.ai/docs/platforms/web/request-mocking)) |
| **Browser** | Chromium, Chrome or Chrome for Testing; viewport; timezone; geolocation; user agent; Chrome extensions; iframes (`autoExpandIframes`); slowMo; pixel ratio ([Browsers](https://momentic.ai/docs/platforms/web/browsers)) |
| **Mobile** | iOS simulators and Android emulators, local or hosted; Expo, React Native and Flutter guides; WebView support; asset channels, tags and aliases; jurisdiction pinning ([Hosted envs](https://momentic.ai/docs/running-tests/hosted-test-environments)) |
| **Email/SMS** | Unlimited inboxes (permanent and ephemeral), SMS numbers with leasing, TOTP ([Email](https://momentic.ai/docs/integrations/email), [SMS](https://momentic.ai/docs/integrations/sms)) |
| **CI** | Templates for GitHub Actions, GitLab, CircleCI, Jenkins, Travis, Buildkite and Azure DevOps; exit codes; `results check`; `progress.json`; stable machine-readable error codes (`MOM_*`, `MOB_*`, `MO_*`) ([changelog Sept 2026](https://momentic.ai/docs/changelog)) |
| **GitHub/GitLab** | PR status comment updated in place; heal PRs (`[auto-heal]` tag, uses the repo PR template, assigns the original authors); AI routing; Mo PR sessions and a Mo check ([GitHub](https://momentic.ai/docs/integrations/github)). GitLab is **read-only**: "Momentic does not write to GitLab: no comments, no merge requests, no pushes" ([GitLab](https://momentic.ai/docs/integrations/gitlab)) |
| **Slack** | Notifications for test runs, Explore and quarantine, with per-type channels, branch filters, custom routing rules and DMs to the linked author ([Slack](https://momentic.ai/docs/integrations/slack)) |
| **Other integrations** | Linear, Jira/Confluence, Notion, Vercel, Cloudflare and MCP servers for Mo. TestRail, Qase and Testiny case sync is a [Claim] on the [Mo page](https://momentic.ai/mo). New Relic reporter; Devin setup |
| **Reports** | JSON, JUnit, Allure, Allure-JSON, Playwright-JSON and Buildkite-JSON reporters; a self-hostable static result viewer; `momentic results view` locally ([Results](https://momentic.ai/docs/running-tests/results)) |
| **Dashboard** | Runs and Run Groups (filters, saved views, timeline bars), run viewer, Health and Failures analytics (pass rate, flake rate, failure categories), Quarantine board, Pull requests page, Agents page, Usage page (Test execution, Infrastructure and AI agents tabs, by label/test/suite/API key), Knowledge, Assets ([changelog](https://momentic.ai/docs/changelog)) |
| **API** | Read-only Analytics API (list runs, list run groups) with cursor pagination ([API reference](https://momentic.ai/docs/api-reference/overview)) |
| **Agent-friendliness** | `llms.txt` and `llms-full.txt`; `.md` versions of every docs page; `/.well-known/agent-skills/index.json`; the `momentic_search_docs` MCP tool; a hosted MCP endpoint with OAuth ([llms.txt](https://momentic.ai/llms.txt)) |
| **Enterprise/security** | SOC 2 Type 2, SAML/OIDC SSO, SCIM, RBAC (Admin and Member), audit logs, uptime SLA, ZDR agreements with model providers, optional training opt-out, a Connector for private networks ([AI data use](https://momentic.ai/docs/account/ai-data-use), [Enterprise](https://momentic.ai/enterprise)) |
| **App graph** | "Maps observed UI states and journeys from run traces for coverage, selection, and risk analysis", available **"By request"** on every plan ([pricing](https://momentic.ai/pricing)) |

---

## 4. Run report and failure output in detail

### 4.1 CLI failure output (repo tests)

The docs show a real example ([docs: auto-maintenance](https://momentic.ai/docs/reliability/auto-maintenance)):
```text
[2/2] ✘ slow-nav.test.yaml (38s)
  1) slow-nav.test.yaml
    Assertion failure
    An AI check failed for a legitimate reason, such as a missing element, a
    change in the page structure, or an unexpected state (e.g. loading state).
    Failed at:
        5 |   - click: the Submit button
     >  6 |   - assert:
        7 |       that: The error message "Your password is invalid!" is visible
    https://app.momentic.ai/runs/cef3a8f6-...
  Tests     2 failed | 0 passed (2)
  Duration  67s
  Run momentic ai triage to attempt automatic fixes · https://momentic.ai/docs/reliability/auto-heal
```
- The **YAML pointer** marks the failing line with `>`, inside the module file if the failure happened there ([changelog Apr 2026](https://momentic.ai/docs/changelog)).
- The failure category label ("Assertion failure") comes with a plain-English explanation, a run URL and a suggested next command.
- With in-flow classification on, the CLI also prints `Classification: BUG / Reasoning: … / Confidence: high / Recoverable: RECOVERABLE` ([docs: momentic ai](https://momentic.ai/docs/cli-reference/momentic/commands/ai)).
- The `--reporter steps` mode prints append-only per-step lines with durations, sections (setup/main/teardown) and indentation for nesting, for CI logs ([docs: run](https://momentic.ai/docs/cli-reference/momentic/commands/run)).
- Stable stderr error line: `momentic-error` with a `MOM_*` code, group, retry advice and whether the fix belongs to your input, your environment or Momentic ([changelog Sept 2026](https://momentic.ai/docs/changelog)).

### 4.2 Machine-readable outputs

- **Momentic JSON report**: `summary {total, executed, skipped, passed, failed, cancelled, quarantined, recovered}` and `runs[] {runId, testId, testName, filePath, labels, status, startedAt, finishedAt, durationMs, attempts, quarantined, recovered, parameters, failure, classification}` ([docs: Results](https://momentic.ai/docs/running-tests/results)).
- **JUnit**: each testcase carries `id`, `base_url`, `run_url`, `started_at`, `finished_at` and `attempts` properties.
- **progress.json**: live, written atomically, with `status`, `totalRuns`, `completedRuns`, `completedSteps`, `totalSteps` and per-run step progress, so tools can show "53 of 70 steps".

### 4.3 Run viewer (dashboard), what a failed step shows

Assembled from [docs: Results](https://momentic.ai/docs/running-tests/results), [Step caching](https://momentic.ai/docs/reliability/step-cache) and the [changelog](https://momentic.ai/docs/changelog):
- **Run header**: status (pass, fail, flaky, quarantined or cancelled), duration and **cost (AI token usage)**, environment, branch, trigger (CLI, API, scheduled or manual), badges (Quarantined with the reason on hover, Recovered, healed status, classification), AI settings and agent versions used, and the CLI version (flagged if outdated).
- **Step tree**: it auto-focuses on the first failed step, and arrow keys move between steps. `If …` rows show `= true/false` inline. Retried steps collapse into one row with expandable `Attempt N` blocks, and while loops expand into `Iteration N`. AI action sub-steps appear as a trajectory with a duration for each sub-step.
- **Step detail pane**: the video replay seeks to the step, with a timeline and speed control. It also shows before/after screenshots, the trace (DOM, network with multi-select filters, console), searchable HTML and accessibility tree and screen XML, **AI reasoning and thoughts**, auto-heal traces, and a **Cache section** with status, reason, cached value and Clear step cache. Thumbs up/down on the AI output record who voted. Panels are detachable. A **Resources** tab shows CPU, for diagnosing timeouts on slow CI runners ([Common problems](https://momentic.ai/docs/account/common-problems)).
- **Failure analysis tab**: category, reasoning, confidence and recoverability. **Classify with AI** runs classification on demand. A manual override requires a reason and can be cleared. There is a "Report error to Momentic" action.
- **Heal details tab**: links to the repair PR or branch. The **Heal timeline** shows orchestrator reasoning, recovery-assessor calls and parallel subagent actions with before/after screenshots. The failure-recovery trajectory and its deliberation time are shown as well.
- **Run group view**: a timeline bar per test (click through to the run), an AI test selection tab with the per-test rationale, and View PR and View auto-heal PR buttons.

Screenshots in the docs: [runs view](https://mintcdn.com/momentic-docs/74ZfuO1WWXQIVJ6H/images/dashboard/results-runs-view.png), [classification with reasoning](https://mintcdn.com/momentic-docs/SZGi8yiMYy_JzZIR/images/reliability/test-authorship-classification.jpg), [healed step analysis](https://mintcdn.com/momentic-docs/SZGi8yiMYy_JzZIR/images/reliability/healed-step-analysis.jpg), [auto-heal PR](https://mintcdn.com/momentic-docs/SZGi8yiMYy_JzZIR/images/reliability/auto-heal-pull-request.jpg), [local editor](https://mintcdn.com/momentic-docs/I8jCFZCGZvEYt8le/images/local-app/local-app-overview.jpg), [network panel](https://mintcdn.com/momentic-docs/I8jCFZCGZvEYt8le/images/local-app/network-debugging.jpg).

### 4.4 Triage output and repair PR

```text
$ npx momentic ai triage test-results --yes --timeout-minutes 10
Healing 2 tests · 1 worker
  ✓ slow-nav.test.yaml (53s)
    Proposed solution: insert two focused TYPE steps before the existing Submit
    action ... The existing assertion was retained unchanged.
  Tests     2 healed (2)
```
The tool calls are streamed (`momentic_get_run`, `momentic_get_step_result`, `preview_step`, `run_step`), and the repair is written as a YAML diff. The heal PR records **root cause, fix and validation**, with links to the base PR and the results ([docs: auto-maintenance](https://momentic.ai/docs/reliability/auto-maintenance)). Exit code 0 means everything healed or warned; exit code 1 means an unhealable failure under the fail or quarantine setting, or a delivery error.

### 4.5 Mo session report

([docs: Mo reports](https://momentic.ai/docs/mo/reports))
- **Verdicts per agent** are `Verified`, `Issues found` or `Blocked` (access, missing data or a sandbox limit). Each verdict carries a summary, the parts verified, and **the gaps it could not close**. Each **control exercised** is marked checked, failed, partial or out of scope.
- **Bug fields**: `kind` (`bug` for a functional finding, which is reproduced; `flag` for a static finding such as a typo, which only has a screenshot), `name`, `summary`, `expected`, `actual`, `reproSteps`, `recording` (start and end times), `screenshot`, plus `id`, `status` (OPEN, accepted, works-as-intended, cannot-reproduce or duplicate) and `triage` (who and when). The reproducer's conversation is attached.
- The documented field list has **no severity field**. The marketing mock-up groups findings as "3 high / 4 med / 2 n/a" ([Mo page](https://momentic.ai/mo)), and the deprecated `bugbash` filed findings "with severity" ([changelog Jul 2026](https://momentic.ai/docs/changelog)).
- **Export** (`qa report <id> --output mo-report`) produces:
  - `report.json`, a manifest, with `summary.status`.
  - `bugs.json`, `verdicts.json` and `triage.json`. An entry with no triage record is still open.
  - For each bug, a `details` JSON file with the page URLs, the reproduction window, and the **console logs, network requests and timestamped annotations scoped to the repro window** (offsets are milliseconds from the start of the reproduction).
  - For each bug, an `issue` **Markdown draft** to paste into Linear or GitHub, with expected and actual behaviour, repro steps, a code diagnosis if one was recorded, evidence links and the `qa` commands to recheck.
  - Artifacts: MP4 (mobile segments), screenshots, **rrweb browser replays** (not video) and network logs. Unavailable logs are `null` while empty logs are `[]`, and each bug carries `warnings`.
  - The export warns on stderr if the report may be partial.

---

## 5. Pricing and plans

From the [pricing page](https://momentic.ai/pricing) (checked 2026-10-29):

| | Free | Pay-as-you-go | Enterprise |
|---|---|---|---|
| Price | $0 forever, no card | **$125/month** plus usage | Custom, "test-based pricing" |
| Included credits | 2,000/month (about 200 runs of 10 steps) | 10,000/month (about 1,000 runs) | Custom |
| Overage | Hard stop | **$0.01875/credit** (1.5x the base rate); top-up of 10,000 credits for $125 | Custom |
| Rollover | None, monthly reset | None | Custom |
| Concurrent hosted browsers | 5 | 25 | Custom |
| Concurrent mobile | 1 (Android or iOS) | 5 Android + 5 iOS | Custom |
| Mobile session length | 15 min | 15 min | 1 h |
| Email inboxes | Unlimited | Unlimited | Unlimited |
| Phone numbers (SMS/OTP) | 0 | 5 | Unlimited |
| Results retention | 30 days | 30 days | Custom |
| Analytics retention | Forever | Forever | Forever |
| SSO | Google | Google + domain claiming | Google + SAML, SCIM, audit log |
| Support | none listed | Shared Slack channel | Priority, dedicated account manager, SLA, onboarding |

**Credit rates (all plans):**

| Item | Credits |
|---|---|
| Normal test step | 1 |
| Step generated by an AI action or failure recovery | 2 |
| V5 locator/assertion effort routing | 1x/2x/3x per query, not configurable ([docs: Agents](https://momentic.ai/docs/ai/agents)) |
| Hosted browser | 1 per minute |
| Hosted Android emulator | 8 per minute |
| Hosted iOS simulator | 15 per minute |
| Failure classification | 100 per run |
| Triage | 500 per run |
| AI test selection | 300 per run |
| Editor iteration | free |

Worked example from the page: 10 steps plus 2 hosted-browser minutes cost 12 credits, which is about $0.225 at the overage rate or $0.15 at the top-up rate. No per-seat fees. A monthly spend limit and alert emails are available on PAYG ([changelog Aug 2026](https://momentic.ai/docs/changelog)).

**Mo pricing:** "Mo is self-serve. Sign up and you get $250 in Mo credits on us. Sessions bill active agent runtime, hosted runtime, and inference against a separate Mo balance. Inspect a session with `qa cost`" ([Mo page](https://momentic.ai/mo)). The docs add that "inference … Momentic bills at cost" and that the scope and effort drive the cost ([docs: Mo sessions](https://momentic.ai/docs/mo/sessions)). **No public per-minute or per-session Mo price was found.**

**Conflicting third-party pricing claims (do not trust):** Kanopy Labs (2026-04-04) lists "Starter $400/month for 5,000 runs, Growth $1,200/month for 20,000 runs, private cloud from $3,000/month" ([Kanopy Labs](https://kanopylabs.com/blog/ai-testing-tools-meticulous-vs-momentic-vs-qa-wolf)). Bug0 says "quote-based pricing" [Competitor-written] ([Bug0](https://bug0.com/knowledge-base/momentic-review)). Both conflict with the current public pricing page. **Hypothesis:** pricing changed in 2026, or these reviews are inaccurate.

---

## 6. Weaknesses, complaints and limits

### 6.1 Admitted in Momentic's own docs [Docs]
- **Web runs on Chromium only**: Chromium, Chrome and Chrome for Testing. There is no Firefox, WebKit or Safari ([Browsers](https://momentic.ai/docs/platforms/web/browsers)). Hosted browsers use a fixed Windows Chrome user agent and a San Francisco geolocation by default.
- **No physical devices**: "Physical devices are not supported" ([llms.txt](https://momentic.ai/docs/llms.txt)). Momentic's QA Wolf comparison credits QA Wolf with real iOS devices ([vs QA Wolf](https://momentic.ai/comparison/momentic-vs-qa-wolf)).
- **No CAPTCHA solving**, and SSO logins are discouraged ([captcha](https://momentic.ai/docs/reference/commands/captcha), [Authentication](https://momentic.ai/docs/core-concepts/authentication)).
- **Developer-only workflow**: Node 22.12+ or 24+ (not 20 or 23), a CLI, YAML and coding agents. The cloud editor and Copilot are deprecated, which removes the no-code path ([Cloud deprecation](https://momentic.ai/docs/get-started/cloud-deprecation)). There is also a schema-version trap: "`npx momentic@latest app` on one laptop can break every pipeline that pins an older version" ([Common problems](https://momentic.ai/docs/account/common-problems)).
- **Feature gaps by platform**:
  - Soft assertions and run assertions are web only.
  - `momentic ai classify` and `triage` operate on web tests; mobile uses the coding-agent skills instead.
  - Mobile has no `autoAuth`, and mobile modules do not cache.
  - Modules cannot call modules, and `if` has no `else`.
  - The AI selection code index covers TS/JS only.
  - Mobile tests are authored only in the local editor: "A browser-based editor for mobile tests is not available yet" ([iOS quickstart](https://momentic.ai/docs/quickstart/ios)).
  - GitLab is read-only, with no MR comments or heal MRs. Healing PRs and status comments are GitHub-only ([GitLab](https://momentic.ai/docs/integrations/gitlab)).
- **Mo limits**:
  - One target per session.
  - OS dialogs, print and `mailto:` block it.
  - It needs a running, reachable app and test accounts.
  - Coverage is only as good as the brief.
  - "A report with no bugs does not prove Mo tested every requested flow."
  - The GitHub check "doesn't verify the deployed revision" ([Mo GitHub](https://momentic.ai/docs/mo/integrations/github)).
  - Workspace repo checkouts can be stale.
- **AI cost and latency**: uncached steps take 4–12 s. First runs are slow (26 s against 1 s for a 4-step login). Failure recovery is limited to 3 per run ([Performance](https://momentic.ai/docs/running-tests/performance)).
- **Lock-in**: no exporter (Enterprise eject only); AI steps have no open-source equivalent; caches, memory and history stay behind ([Test portability](https://momentic.ai/docs/get-started/test-portability)).
- **Data**: "Momentic may use data from self-serve accounts to improve its agents". AI traces are kept in Langfuse "indefinitely by default" ([AI data use](https://momentic.ai/docs/account/ai-data-use)).
- **Short retention and sessions**: results are kept 30 days on Free and PAYG, and mobile sessions last 15 minutes ([pricing](https://momentic.ai/pricing)).

### 6.2 Third-party and competitor-written criticism
- **[Competitor-written] Bug0** (updated 2026-07-31, sells $2,500/month managed QA): "Momentic supports Chromium and Chrome. Safari and Firefox are on the roadmap"; "CSS bugs that appear only in Safari or Firefox will slip through"; "there's no managed option"; "Quote-based pricing makes it hard to budget". Its claims that Momentic is **"web-only"** and that tests are "stored inside the platform" are **outdated or wrong** according to current docs, which show mobile and YAML in the repo ([Bug0 review](https://bug0.com/knowledge-base/momentic-review)).
- **[Competitor-written] TestSprite** (2026-08-04): "API testing is secondary, not primary"; "Browser coverage is Chromium-first"; "Tests don't export to other frameworks"; "Usage-based pricing can be hard to budget for spiky workloads" ([TestSprite](https://www.testsprite.com/blog/what-is-momentic-features-limitations-and-best-fit-teams)).
- **[3rd-party] Kanopy Labs** (2026-04-04, an evaluation by an agency founder; the method is not published):
  - Expects "85 to 90%" of natural-language tests to work on the first attempt: "The AI is good, but it is not magic."
  - Self-heal fixed 93% of broken selectors across 150 tests after a refactor, so about 7% needed manual updates.
  - "Most flakes come from misidentified elements on pages with many similar components, such as data tables or repeated cards."
  - Cites cloud-only execution as a data-residency blocker. That claim is **outdated**: CLI-local execution is now the default.
  - Source: [Kanopy Labs](https://kanopylabs.com/blog/ai-testing-tools-meticulous-vs-momentic-vs-qa-wolf).
- **[3rd-party] QASkills.sh** (2026-07-07, no hands-on testing): "deep-dive debugging is still easier in code-first tools"; "fuzzy AI assertions can pass while underlying data is wrong"; "heavy canvas UIs, virtualized lists, and aggressive A/B testing frameworks challenge intent resolution"; "AI resolution adds per-step latency versus compiled selectors" ([QASkills](https://qaskills.sh/blog/momentic-ai-testing-guide-2026)).
- **Momentic's own blog** acknowledges that caches had failure modes: cross-branch pollution, pollution across versions, false misses from randomised classnames and **false hits on nth-child selectors in lists**, for example "the menu button in the Alice row" picking Bob's row ([blog: user intent](https://momentic.ai/blog/teaching-browser-agents-user-intent)). Remaining open problems it lists: "stronger relativity checks" and SVG icon disambiguation ([blog: ClickHouse](https://momentic.ai/blog/postgres-to-clickhouse-migration)).
- **Community sentiment: thin.** Searches found **no Reddit threads and no Hacker News discussion** about the product ([search notes](#sources-and-search-log)). G2 returned HTTP 403 to fetches, so no G2 ratings or reviews could be read. The G2 listing summary seen in search results describes "E2E, UI, API, and accessibility testing" [3rd-party summary, unverified] ([G2](https://g2.com/products/momentic/reviews)). The one popular video (about 24k views), "E2E Testing AI Agent – Cursor & Playwright MCP vs Momentic" by Beau Carnes, includes a Momentic referral link (`momentic.plug.dev`) in its description. **Hypothesis:** it is sponsored ([YouTube](https://www.youtube.com/watch?v=J3gGCTLstx4)).

### 6.3 Gaps relative to Proov's scope (from the docs search)
No documented features cover any of the following:
- accessibility audits (WCAG or axe);
- performance audits (Lighthouse or Core Web Vitals);
- security-header or TLS checks;
- Arabic, RTL or i18n testing;
- responsive multi-viewport sweeps (a viewport is a per-test setting, with no automatic sweep);
- full-site crawl of every page;
- a go-live verdict for non-engineers.

**Payments**: there is only a guide to "monitor a third-party flow" such as a Stripe iframe in test mode ([guide](https://momentic.ai/docs/guides/use-cases/monitor-a-third-party-flow)), and Mo's FAQ says "Human testers still cover local payment methods and real hardware" ([Mo page](https://momentic.ai/mo)).

---

## 7. What to copy: concrete and buildable

These are ordered by how much each would strengthen Proov's "URL in → verified bugs plus go-live verdict" promise.

### 7.1 Independent reproducer gate (only reproduced bugs reach the report)
**What Momentic does:** the agent that found a suspected functional bug never confirms it. A reproducer agent takes the finding, starts a **fresh browser context** with the same auth setup and **equivalent but fresh test data**, and re-walks the flow from the beginning. Only a reproduced bug is filed as `kind: bug`. Static issues such as typos are `kind: flag` with a screenshot and no reproduction ([docs: Mo](https://momentic.ai/docs/mo/index), [why Mo](https://momentic.ai/docs/mo/why-mo)).
**Build:**
- Finding schema: `{id, kind: bug|flag, name, summary, expected, actual, reproSteps[], url, evidence{video_window, screenshot, console[], network[]}, reproducer{status: reproduced|not_reproduced|blocked, attempts, transcript_id}}`.
- Pipeline: `explorer → suspect queue → reproducer worker pool`. Each reproducer is a new browser context with no cookies, replays the auth recipe, then executes `reproSteps` with LLM guidance plus a check that `actual` is observed. It gets up to N=2 attempts.
- Only `reproduced` goes into the "Verified bugs" section. `not_reproduced` goes to an internal "unconfirmed" bucket, which can be shown collapsed.
- **Proov twist:** deterministic audit findings such as missing security headers, axe violations and broken links are `flag` type. They need no reproduction, but should be re-fetched once to rule out transient network errors.

### 7.2 A verdict and coverage-gap report that is honest about what wasn't tested
**What Momentic does:** each agent returns `Verified`, `Issues found` or `Blocked` with its reason (access, data or sandbox), what was verified, and **the gaps it could not close**. Each control exercised is marked `checked | failed | partial | out_of_scope`. Mo states that "a report with no bugs does not prove Mo tested every requested flow" ([docs: Mo reports](https://momentic.ai/docs/mo/reports)).
**Build:** Proov's go-live verdict should be computed from a coverage matrix: `pages × checks (functional, a11y, perf, responsive, security, RTL, payments)`, each cell `pass | fail | blocked(reason) | not_applicable`. The verdict rule should be explicit, for example GO only if there are no verified bugs of severity ≥ high and fewer than X% blocked cells on critical flows. Blocked reasons should be enumerated (`login_required`, `access_blocked`, `captcha`, `quota_exceeded`, `needs_test_data`), as Mo does with `blockerReason` ([docs: qa status](https://momentic.ai/docs/cli-reference/mo/commands/status)). Show "What we could not check and why" as a first-class section.

### 7.3 An evidence bundle per bug, scoped to the repro window, with an export for coding agents
**What Momentic does:** per bug, a `details.json` with console, network and annotations **filtered to the reproduction window**, with timestamps as ms offsets; an rrweb replay plus MP4; and a **Markdown issue draft** ready to paste into Linear or GitHub. The export is a directory with a manifest (`report.json`, `bugs.json`, `verdicts.json`, `triage.json`). Missing evidence is `null` and empty evidence is `[]`, with per-bug `warnings` ([docs: Mo reports](https://momentic.ai/docs/mo/reports)).
**Build:**
- Record every agent browser with rrweb, plus CDP console and network.
- On a finding, store `repro_start_ts` and `repro_end_ts` and slice the logs to that window.
- Generate `issue.md` from a template: Title / Environment / Steps / Expected / Actual / Evidence links / Console errors / Failed requests.
- Offer a "Download for your developer / coding agent" zip and a "Copy as GitHub issue" button. This is cheap to build and makes reports actionable.

### 7.4 The "works as intended" → knowledge base loop, to kill repeat false positives
**What Momentic does:** triage decisions are Accept, Works as intended, Can't reproduce and Duplicate. "Works as intended" asks for a reason, **drafts a knowledge-base entry**, and once accepted, later runs retrieve it and stop re-flagging the behaviour. KB entries carry a type (terminology, agent rule or flow), a scope (org, app, environment or test), a trust score from 0 to 100, version history, and a **Usage tab** listing runs that cited the entry. Agents must cite the entries they used ([docs: Mo triage](https://momentic.ai/docs/mo/triage), [Knowledge base](https://momentic.ai/docs/ai/knowledge-base)).
**Build:**
- A per-site KB table: `{id, site_id, scope{path_glob?, flow?}, type, text, trust, source: manual|suggested|system, created_by, version}`.
- Embed and retrieve the top-k entries into the explorer and judge prompts.
- Require citations by entry ID in the judge's rationale, so the UI can show "suppressed because of rule #12".
- One click on a finding, "Not a bug", opens a reason field. The LLM drafts a KB rule, and the user approves or edits it.

### 7.5 A brief template, clarifying questions and a prohibited-actions guardrail
**What Momentic does:** the brief has fixed fields: target, scope, expected behaviour, accounts and roles, test-data rules, and **prohibited actions** (payments, deletes, outbound email). Mo asks for missing access or context **before** starting, and that clarification time is not billed. The effort tiers are 15, 30, 60 and 120-minute budgets ([docs: brief](https://momentic.ai/docs/mo/brief), [sessions](https://momentic.ai/docs/mo/sessions)).
**Build:** a Proov intake form that is not free text: URL; "Is this production?"; test account(s); "May we create data? Where?"; checkboxes for "Never: submit real payment / delete / send email / change settings"; and a depth slider of Quick (15 min), Standard (30), Deep (60) or Full-site (120). Enforce prohibited actions in the agent tool layer, for example by blocking clicks whose resolved element text or role matches "Pay", "Delete" or "Place order" when prohibited, rather than only in the prompt. Before starting, run a pre-flight to check that the URL is reachable, that login works, and whether a WAF or CAPTCHA is present, and ask the user about blockers.

### 7.6 An intent-validated step and locator cache (cheap, deterministic re-runs)
**What Momentic does:** after AI resolves "the blue Sign up button", it stores (a) N unique CSS selectors plus a DOM snapshot, and (b) the **attributes the model said it used** and the **related elements** it used. On replay, all selectors are evaluated, the majority element is chosen and validated against the required attributes and relations, and the action runs with no LLM call. On mismatch, it re-resolves with AI and updates the entry. The key is `(test, step, description, interpolated vars, tool version, branch, commit)` with a 14-day TTL. The cache is only written on passing, eligible runs. The UI shows hit, miss or busted plus the reason, and a "clear entry" button ([§2.5](#25-caching-of-ai-resolved-locators-key-engineering-detail)).
**Build for Proov:** cache per `(site, normalized_url_template, step_intent_text)`. Generate selectors in priority order: role+name, data-testid, text, CSS path. Skip nth-child unless anchored to a stable ancestor. Strip volatile attributes such as hashed class names, generated IDs and `src` file:line, and normalise SVG IDs. Store `required_attrs` from the LLM's own output and require the locator LLM to emit them **after** its reasoning, as Momentic found worked best. This gives cheap **recheck runs** after a customer fixes bugs, and consistent results between runs (a trust signal).

### 7.7 Execute → Replay → Heal trajectories for goal steps
**What Momentic does:** the agent has three tools: `execute_step` (emit structured commands like `--step-type CLICK --description "…"`), `splice_generated_steps` (save a replayable list of cache IDs) and `finish` (success, message and an **auto-generated postcondition**). Later runs replay with no LLM. If the postcondition fails, the agent is reintroduced to repair the trajectory, and a separate reviewer (not the actor) judges success. Conditional UI is cached as `If <condition>` branches ([blog: tool-based agents](https://momentic.ai/blog/tool-based-agents-for-e2e-testing), [changelog Aug 2026](https://momentic.ai/docs/changelog)).
**Build:** Proov's core flows (signup, login, add to cart, checkout up to payment, contact form) as goal-level steps. The first run discovers the trajectory. Re-scans and rechecks replay it, and the LLM is called only on divergence. Keep "actor ≠ judge": a separate LLM call with the screenshot and the recorded actions decides whether the goal was met.

### 7.8 A failure classification taxonomy and outage circuit breaker
**What Momentic does:** the categories are `BUG`, `APPLICATION_CHANGE`, `TEST_AUTHORSHIP`, `TEST_SETUP` (missing credentials or data), `INFRA` (slow loads or outage), `MOMENTIC_ISSUE` (the tool's own fault) and `OTHER`. Each has a confidence and a recoverability flag and routes to heal, warn or fail. It also separates a product defect that only the test environment reveals from an environment failure. The circuit breaker skips triage when there are at least 20 failures and at least 50% failed: "a single outage, not many separate bugs" ([docs: momentic ai](https://momentic.ai/docs/cli-reference/momentic/commands/ai), [auto-maintenance](https://momentic.ai/docs/reliability/auto-maintenance)).
**Build:** before showing any finding, run a classifier pass that can label it `PROOV_ISSUE` (our agent's mistake), `ENV_BLOCKED` (WAF, CAPTCHA or a staging outage) or `SITE_BUG`. Only `SITE_BUG` reaches the customer as a bug. The others go to "blocked/coverage gaps". Add a site-down breaker: if most pages fail at once, report a single "site unreachable or unstable" finding instead of 200 bugs.

### 7.9 OTP infrastructure: ephemeral inboxes and leased SMS numbers
**What Momentic does:** `email.create()` gives a per-run inbox that is deleted after 24 h. `email.fetchLatest({inbox, afterDate, timeout})` polls for mail. `sms.lease()` checks out a number exclusively for the duration of a test, released by process cleanup with a server-side TTL sweep as backup, and fails clearly when the pool is exhausted ([docs: Email](https://momentic.ai/docs/integrations/email), [SMS](https://momentic.ai/docs/integrations/sms)).
**Build:** a mail domain with catch-all (for example via SES or Postmark inbound) keyed by random local part; a Twilio number pool with Redis leases using `SET NX PX` plus a TTL sweeper; and an agent tool `get_latest_otp(channel, after_ts)` with built-in 6-digit and magic-link extraction. This unlocks signup and 2FA flows on customer sites. Proov needs this for the claim that it tests sites "A–Z", including sites in Arabic-speaking markets with SMS OTP.

### 7.10 Run assertions over the video and soft assertions
**What Momentic does:** `runAssertions` are natural-language statements that must have been true at some point during the run, such as a toast appearing or "updating…" being shown. They are evaluated after the run against **frames sampled from the video** with ffmpeg. Soft assertions record FAIL and continue ([docs: Writing assertions](https://momentic.ai/docs/core-concepts/writing-assertions)).
**Build:** keep a low-fps screenshot stream (2–4 fps) during each flow. After the flow, ask the judge LLM "did X happen at any point?" over the sampled frames. This catches missing success toasts, spinners that never resolve and error flashes. Soft checks let one scan report many independent issues per page instead of stopping at the first.

### 7.11 Test step format worth borrowing (for Proov's internal flow definitions)
- **A bare string is an AI goal.** `{click: "Submit"}` is the short form and `{click: {on: "Submit", retries: 1}}` the long form ([docs: Steps](https://momentic.ai/docs/core-concepts/steps)).
- **Single quotes mean an exact match**; unquoted text is fuzzy ([Finding elements](https://momentic.ai/docs/core-concepts/finding-elements)).
- **AI checks are separate from deterministic checks**: `assert` (DOM, a11y tree and screenshot), `assertVisually` (screenshot only) and `checkElement*` (exact). Guidance to keep checks under 20 words, single-focus and unambiguous. Do not assert on transient UI.
- `before`/`after` sections, where a setup failure is reported as "setup failure" rather than a bug. **Proov twist:** a login failure becomes "blocked", not "bug".

### 7.12 Results UI details worth copying
Auto-focus the first failed step and navigate with arrow keys. Show retries as `Attempt N` and conditionals as `= true/false` inline. Show each step's **AI reasoning** next to before/after screenshots and a video that seeks to the step. Give network and console multi-select filters, and searchable HTML and accessibility trees. Show a per-run **cost** in the header. Add thumbs up/down on AI judgements to collect training signal ([docs: Results](https://momentic.ai/docs/running-tests/results), [changelog](https://momentic.ai/docs/changelog)). For non-engineer buyers, put a summary card on top: verdict, counts and blocked areas.

### 7.13 Machine-readable live progress and stable error codes
Write `progress.json` atomically, with completed and total steps, for the UI's progress bar and for API clients. Emit errors as one machine-readable line with a stable code, retry advice and "whose fix is it: input, environment or vendor" ([docs: Results](https://momentic.ai/docs/running-tests/results), [changelog Sept 2026](https://momentic.ai/docs/changelog)).

### 7.14 Agent-native distribution
Momentic publishes `llms.txt`, `llms-full.txt`, `.md` versions of every docs page, an agent-skills index, a `qa` CLI with JSON output and documented exit codes (2 = needs input, 4 = stopped), and a "paste this setup prompt into your coding agent" quickstart ([docs: Mo quickstart](https://momentic.ai/docs/mo/quickstart)). A Proov `npx proov <url>` with JSON output and an export for coding agents would plug into the same Claude Code and Cursor loop.

### 7.15 GitHub PR trigger and check
Start a scan from a PR comment or label, auto-discover the Vercel, Netlify or Cloudflare preview URL (retrying for up to 10 min), and post a check with pass, fail or neutral. Neutral means only static findings or incomplete work ([docs: Mo GitHub](https://momentic.ai/docs/mo/integrations/github)).

---

## 8. Implications for Proov's positioning

Every item below is my own analysis, not a verified fact.
- **Momentic is aimed at engineering teams with coding agents.** The buyer runs a CLI, writes or reviews YAML, and wires up CI. Mo lowers the barrier, but it still needs a written brief, test accounts and engineering review. Proov's "paste a URL, get a go-live verdict" is aimed at a broader buyer: agencies, founders, PMs and non-technical owners in MENA.
- **Breadth gap**: Momentic does functional E2E plus visual diff only. Proov's built-in a11y, performance, responsive, security-header, Arabic/RTL and payment checks are things Momentic does not document. The pitch can be "Mo checks that flows work. Proov checks that the whole site is ready to go live."
- **Cross-browser gap**: Momentic is Chromium only. If Proov can run WebKit and Firefox (for example through Playwright projects), it catches Safari-only CSS bugs that Momentic cannot.
- **Do not compete on CI and test-suite depth.** Momentic is years ahead there: caching, heal PRs, classification and AI selection. Compete on the verified-bug report and verdict, and borrow their reproducer, evidence-bundle and KB-loop ideas.
- **Pricing contrast**: Mo bills by agent runtime plus inference from a $250 trial balance. Proov could offer **flat per-scan pricing** that a non-technical buyer can predict. Third parties already complain that Momentic's usage pricing is hard to budget ([TestSprite](https://www.testsprite.com/blog/what-is-momentic-features-limitations-and-best-fit-teams)) [Competitor-written].

---

## Sources and search log

**Primary (vendor):**
- [momentic.ai](https://momentic.ai)
- [pricing](https://momentic.ai/pricing)
- [Mo page](https://momentic.ai/mo)
- [enterprise](https://momentic.ai/enterprise)
- [security](https://momentic.ai/security)
- [llms.txt](https://momentic.ai/llms.txt), [llms-full.txt](https://momentic.ai/llms-full.txt)
- [docs llms.txt](https://momentic.ai/docs/llms.txt), [docs llms-full.txt](https://momentic.ai/docs/llms-full.txt): about 300 pages, all read through this dump
- [changelog](https://momentic.ai/docs/changelog): Feb 2025 – Sept 2026
- [blog index with dates](https://momentic.ai/blog/llms.txt)

**Blog posts used:**
- [Mo launch (2026-09-28)](https://momentic.ai/blog/mo-launch)
- [Testing must be token efficient](https://momentic.ai/blog/testing-must-be-token-efficient)
- [The harness will not save you](https://momentic.ai/blog/the-harness-will-not-save-you)
- [Tool-based agents (2026-06-12)](https://momentic.ai/blog/tool-based-agents-for-e2e-testing)
- [Teaching browser agents user intent (2026-06-01)](https://momentic.ai/blog/teaching-browser-agents-user-intent)
- [Postgres → ClickHouse (2026-06-05)](https://momentic.ai/blog/postgres-to-clickhouse-migration)
- [Series A (2025-11-24)](https://momentic.ai/blog/series-a)

**Comparison pages (vendor-written about competitors):**
- [vs QA Wolf](https://momentic.ai/comparison/momentic-vs-qa-wolf)
- [vs Autonoma](https://momentic.ai/comparison/momentic-vs-autonoma)
- 13 others are listed in [llms.txt](https://momentic.ai/llms.txt)

**YouTube (descriptions read via watch pages):**
- [Introducing Mo (2026-09-28)](https://www.youtube.com/watch?v=5RMQVtk-ayE)
- [Tool-based agents (2026-06-03)](https://www.youtube.com/watch?v=qou4BfnLFAo)
- [Failures that mean something (2026-06-10)](https://www.youtube.com/watch?v=NPt7P0kIxhc)
- [Coverage that grows (2026-06-22)](https://www.youtube.com/watch?v=Q5qJ2m2Pgas)
- [Agentic Quality Platform (2026-06-22)](https://www.youtube.com/watch?v=h2nmrEcj9x4)
- [4-minute demo (2024-01-12, old no-code cloud editor)](https://www.youtube.com/watch?v=hpkLvmC2Y-o)
- [Beau Carnes: Cursor & Playwright MCP vs Momentic (2026-09-10, has a Momentic referral link)](https://www.youtube.com/watch?v=J3gGCTLstx4)

**Press:**
- [TechCrunch 2025-11-24](https://techcrunch.com/2025/11/24/momentic-raises-15m-to-automate-software-testing/)
- [SiliconANGLE 2026-09-28](https://siliconangle.com/2026/09/28/momentic-debuts-mo-ai-agent-to-automate-software-testing-without-scripts/)

**Third-party and competitor reviews:**
- [Bug0](https://bug0.com/knowledge-base/momentic-review) [Competitor-written]
- [TestSprite](https://www.testsprite.com/blog/what-is-momentic-features-limitations-and-best-fit-teams) [Competitor-written]
- [Kanopy Labs](https://kanopylabs.com/blog/ai-testing-tools-meticulous-vs-momentic-vs-qa-wolf)
- [QASkills.sh](https://qaskills.sh/blog/momentic-ai-testing-guide-2026)
- [rfp.wiki](https://www.rfp.wiki/artificial-intelligence/momentic): AI-generated and low-confidence, not used for claims

**Searches that found nothing useful:**
- Reddit: `site:reddit.com momentic testing` and `Momentic AI testing review reddit` returned no Reddit threads.
- Hacker News: `Momentic momentic.ai Hacker News` returned no HN discussion of the product.
- G2 (`g2.com/products/momentic/reviews`) and TheCTOClub returned HTTP 403 to fetches, so they were not read.
- A name clash exists with "Momentic", an unrelated SEO consultancy (momenticmarketing.com).
