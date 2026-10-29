# QA.tech UX, screens, flows and design: a brief for the Proov dashboard redesign

Researched 2026-10-29. This is read-only research: no sign-up, no log-in, no form submitted, nobody contacted. It extends [qa-tech.md](qa-tech.md), which covers features, pricing and weaknesses. This file covers **what the app looks like and how people move through it**, then turns that into a design for Proov's dashboard.

## Contents

- [0. What matters most](#0-what-matters-most)
- [1. Sources and how far to trust them](#1-sources-and-how-far-to-trust-them)
- [2. Information architecture](#2-information-architecture)
- [3. Screen by screen](#3-screen-by-screen)
- [4. Flows](#4-flows)
- [5. Visual design language](#5-visual-design-language)
- [6. Logic and features Proov does not have yet](#6-logic-and-features-proov-does-not-have-yet)
- [7. Recommended Proov dashboard (black theme)](#7-recommended-proov-dashboard-black-theme)
- [Appendix: screenshot index](#appendix-screenshot-index)

**Citation rules used here:**
- Every statement about QA.tech links a URL or names a screenshot in [qa-tech-ux/](qa-tech-ux/).
- `app2026-*` screenshots are frames of QA.tech's own HTML replicas of its app, taken from the homepage films (see §1).
- `app2025-*` screenshots are real app screenshots that QA.tech published in its docs, changelog and marketing pages.
- **Hypothesis:** marks my own inference.

---

## 0. What matters most

1. **The app is now chat-first.** The project home leads with a chat box. Most creation, triage and fixing happens in a conversation that has a "canvas" pane next to it ([changelog 2026-09-22](https://qa.tech/changelog/2026-09-22), [changelog 2026-10-21](https://qa.tech/changelog/2026-10-21), `app2026-01-home-dashboard.png`, `app2026-04-chat-suggested-tests-results-canvas.png`). The chat cannot work without an LLM. Proov should take the canvas pattern and the inline forms, but its home has to stay deterministic: a URL box, the verdict and the to-dos.
2. **The best screen is the run result**, a three-column layout:
   - **Left:** the plan (the steps).
   - **Middle:** the trace (each step with a timestamp, the agent's reasoning and sub-actions).
   - **Right:** the live browser during the run, then an **Assessment Report** with a verdict pill, a summary that cites `Step N`, Key observations, Notes & hypotheses, the final screenshot and a video.
   - **Bottom:** tabs for Console, Network, Page, Test & Agent, Graph and Log, with an "Only errors" filter (`app2026-08-test-result-assessment-report.png`).
   - Proov should copy this structure for each finding.
3. **A KPI strip heads every result:**
   - Result, Classification, Environment, Outbound IP, Started/duration, **Last 5 runs** as coloured squares, and **Issues → "2 Critical"** (`app2026-09-mobile-result-failed.png`).
   - The status vocabulary is small and consistent: Passed/Failed pills, Succeeded/Failed/Pending/Queued/Re-running in lists, and Verified/Needs attention/Broken for a whole run (§4.7).
4. **Failures are triaged before anyone has to read them.** In chat, failures are split into a pale red card ("this looks like a genuine application bug") and a pale amber card ("this is a test issue, not a bug"). The test is then edited and rerun (`app2026-05-chat-failure-triage-bug-vs-test-issue.png`). Run pages open on an **Analysis** tab that holds the verdict ([regression review agent](https://docs.qa.tech/regression-testing/regression-review-agent)). For Proov, this is the presentation layer for "only verified bugs".
5. **Blockers become Todos that show their impact:**
   - Each Todo has a title, Open and Urgent pills, impact numbers ("PRs affected 38 · Blocked tests 12 · Seen 19×"), a recommended next step and **Solve in Chat** (`app2026-12-todo-and-coverage-trend.png`).
   - Proov already produces to-dos (`packages/pipeline/src/todos.ts`), but it shows them as a plain list (`apps/api/public/dashboard.html`).
6. **Onboarding to first results.** Self-serve is sign-up, then a GitHub connect wizard, then "Set up with AI" in chat. The chat crawls, asks for credentials in an inline form, suggests tests, creates and runs them, and the results stream into the canvas ([changelog 2026-04-16](https://qa.tech/changelog/2026-04-16-new-onboarding), [2026-09-22](https://qa.tech/changelog/2026-09-22), `app2026-03-*`, `app2026-04-*`). Their own estimates run from "start testing in minutes" (homepage) to "a stable set of tests running within days" ([pricing FAQ](https://qa.tech/pricing)). A guided proof of concept needs 1–5 days of IT work ([POC checklist](https://docs.qa.tech/getting-started/poc-setup-checklist)). Proov's "paste a URL" flow is much shorter, and the design should make that obvious.
7. **The visual language is calm, light and dense:**
   - Inter, white surfaces, hairline borders (#e7e9ef), black primary buttons, and one indigo accent (#4f46e5) for links.
   - Pastel-tinted status pills: green, rose and amber.
   - A slim icon-only left rail.
   - Values extracted from the film CSS ([qatech-anim.html](https://qa.tech/qatech-anim.html)).
   - All of it maps directly onto Proov's existing black tokens (§5.6).

---

## 1. Sources and how far to trust them

| Source | What it is | Trust |
|---|---|---|
| **Homepage films**: [qatech-anim.html](https://qa.tech/qatech-anim.html) (coverage), [qatech-anim-pr.html](https://qa.tech/qatech-anim-pr.html), [qatech-anim-testrun.html](https://qa.tech/qatech-anim-testrun.html), [qatech-anim-mobile.html](https://qa.tech/qatech-anim-mobile.html), [qatech-anim-auth.html](https://qa.tech/qatech-anim-auth.html) | Hand-built HTML/CSS replicas of the 2026 app. They play in the homepage hero tabs ("Explore and improve test coverage", "Verify every change on a PR", "Run tests, find broken flows", "Test mobile apps"; the tab list is in the site bundle `qa.tech/assets/index-*.js`). I rendered them at 1920×1080 and froze frames with the films' own `#t=<ms>&play=0` hash. | High for layout and labels. **Hypothesis:** they are faithful to the live app, because the field names match the docs and API, e.g. the Assessment Report sections match [Get run test case](https://docs.qa.tech/api-reference/runs/get-run-test-case) and the network columns match [run logs](https://docs.qa.tech/api-reference/runs/get-run-test-case-logs). Data is fake ("ACME Signal CRM"). |
| **2025 app screenshots** in the changelog (e.g. [test-plans](https://qa.tech/changelog/test-plans), [duplicate-tests-with-ease](https://qa.tech/changelog/duplicate-tests-with-ease)), the docs ([creating tests](https://docs.qa.tech/best-practices/creating-tests), [configs](https://docs.qa.tech/core-concepts/configs), [knowledge graph](https://docs.qa.tech/core-concepts/knowledge-graph)) and marketing ([solutions/ctos](https://qa.tech/solutions/ctos), [solutions/qa-testers](https://qa.tech/solutions/qa-testers)) | Real app screenshots | Real, but older. The 2025 app had a labelled sidebar. The 2026 app uses an icon rail and is chat-first. |
| **Docs text**: all 170 pages in [llms.txt](https://docs.qa.tech/llms.txt) | Screen and flow descriptions, plus app routes such as `app.qa.tech/current-project/settings/network` | High. QA.tech describes its own product here. |
| **Changelog text 2026**: 123 entries on [qa.tech/changelog](https://qa.tech/changelog) | Recent UI changes. Every 2026 entry is text-only (I found no images in 2026 entries). | Vendor claim |
| **Marketing pages**: screenshots `home--*`, `product*`, `pricing--*`, `product-quality-audit--*`, `solutions-qa-testers--full.png` | Site design and positioning | Vendor claim |

Docs pages with product UI images: only 12 of 170 pages carry any image at all. That count comes from grepping the markdown and the rendered HTML of every page. The **dashboard, run results, issue, AI chat, PR review and notification pages have no screenshots in the docs**. For those screens the films and the changelog are the only visual sources.

---

## 2. Information architecture

### 2.1 Object hierarchy
**Organization → Project → Application (Web / Mobile / API) → Environment** ([Projects](https://docs.qa.tech/core-concepts/projects), [Applications & Environments](https://docs.qa.tech/core-concepts/applications-and-environments)).
- Inside a project: **Scenarios** (folders) contain **Test cases**, which are Active, Draft or Archived and have revisions ([Test drafts](https://docs.qa.tech/core-concepts/test-drafts)).
- **Test plans** group test cases ([Test plans](https://docs.qa.tech/core-concepts/test-plans)).
- **Runs** contain **run test cases** ([Tests and Results](https://docs.qa.tech/core-concepts/tests-and-results)).
- Other objects: **Issues** ([Issues](https://docs.qa.tech/core-concepts/issues)), **Todos** ([regression review agent](https://docs.qa.tech/regression-testing/regression-review-agent)), **Pull requests** ([changelog 2026-05-29](https://qa.tech/changelog/2026-05-29)) and **Chats** ([AI Chat](https://docs.qa.tech/core-concepts/ai-chat-assistant)).

### 2.2 Navigation: 2025 vs 2026
**2025: labelled sidebar** (`app2025-01-test-cases-list-sidebar.png`)
- **Project group:** Dashboard, Test Cases, Results, Issues, Insights, Configuration.
- **Organization group:** Settings.
- **Footer:** Book a call with us, Documentation, a project switcher card ("Makerkit · Web App"), Collapse Sidebar.
- **Top:** a breadcrumb ("Home / Test Cases") and a green **Free Plan** pill at top right.

**2026: icon-only rail plus chat**
- The left rail has a dark logo tile, then 5–9 outline icons, then a highlighted **chat** button and the user avatar at the bottom (`app2026-01`, `app2026-04`, `app2026-09`).
- The rail appears in every view; the selected icon gets a light grey tile. The number of icons differs between films (5 in `app2026-09`, 9 in `app2026-01`).
- **Hypothesis:** the rail can expand to show labels. The PR film shows a `»` expand control above the chat button (`app2026-11-pr-review-detail.png`).

Named destinations in 2026, with where each name comes from:

| Destination | Route or label evidence | Purpose |
|---|---|---|
| **Home** (project dashboard), tabs **Overview** / **My items** | Breadcrumb "ACME Signal CRM / Home" in `app2026-01`; [Ownership § My items](https://docs.qa.tech/core-concepts/ownership); route `app.qa.tech/current-project` ([Running tests](https://docs.qa.tech/best-practices/running-tests)) | Start a chat. See recent runs, KPIs and the AI project summary. "Ideas for you" and "Connect your tools" ([changelog 2026-09-22](https://qa.tech/changelog/2026-09-22)) |
| **Chat** (conversation list via the history icon; rename/archive in the history list and **Cmd+K**) | [changelog 2026-10-21](https://qa.tech/changelog/2026-10-21) ("A redesigned chat with canvas tabs") | Create, edit and run tests; crawl; triage; solve Todos |
| **Test Cases**, plus **Drafts** and **Archived** sidebar items | Route `/current-project/scenarios` ([Running tests](https://docs.qa.tech/best-practices/running-tests)); Drafts/Archived items ([changelog 2026-03-25](https://qa.tech/changelog/2026-03-25)) | Manage the suite by scenario |
| **Test Plans** | Route `/current-project/test-plans` ([Test plans](https://docs.qa.tech/core-concepts/test-plans)); `app2026-06-test-plans-list.png` | Group tests; schedules; Run Tests |
| **Results** → Run → Test Case Result | Breadcrumb "Home / Results / Run mIBuCv / Test Case Result" in `app2026-09` | Run history; run page with Analysis and Grid tabs |
| **Pull Requests** | "The 'Pull Requests' nav item in the project sidebar…" ([changelog 2026-05-29](https://qa.tech/changelog/2026-05-29)); `app2026-10` | PR reviews |
| **Coverage** | Route `/current-project/coverage` ([Crawling](https://docs.qa.tech/core-concepts/crawling)) | Feature map and gaps |
| **Todos** | "files a todo under **Todos**" ([regression review agent](https://docs.qa.tech/regression-testing/regression-review-agent)); breadcrumb "Home / Todos / …" in `app2026-12` | Blockers only a person can fix |
| **Insights** | "More Insights ›" link on Home (`app2026-01`); 2025 sidebar item (`app2025-01`) | Trends, time saved |
| **Issues** | Present in the 2025 sidebar (`app2025-01`). In 2026, "There is no Issues item in the sidebar and no project-wide issues list" ([Issues](https://docs.qa.tech/core-concepts/issues)) | Issue pages reached from results |
| **Settings** (project) | Routes `/settings/applications`, `/configs`, `/knowledge` (tabs Assistant / Test Agent / Library), `/crawling`, `/network`, `/device-presets`, `/os-tools/email`, `/integrations` (GitHub PR Reviews, GitLab, Slack, Teams, Jira, Linear, Trello, TestRail, Xray, Custom MCP, status badge), plus General ("Automatic reruns") — all from links across the docs ([Knowledge](https://docs.qa.tech/core-concepts/knowledge), [changelog 2026-06-16](https://qa.tech/changelog/2026-06-16)) | Configuration |
| **Organization Settings** | General, Members, Projects, Subscription, Connections (`app2025-08-settings-configs.png`); API Keys, Authentication → Domains, MCP Server ([Org access](https://docs.qa.tech/configuration/organization-access), [MCP](https://docs.qa.tech/integrations/mcp)) | Team and billing |
| **Command palette** (Cmd/Ctrl+K) | "Copy Current Organization UUID", chat rename/archive ([changelog 2026-06-30](https://qa.tech/changelog/2026-06-30), [2026-10-21](https://qa.tech/changelog/2026-10-21)) | Fast jumps |

**Hypothesis:** the rail order in the auth film (`app2026-01`) is Home(?), Test Cases (selected on Home), Results, Runs/Play, Pull Requests (branch icon), Rules/Agent (shield), Todos/Issues (alert), History/Insights (clock), Coverage (target). The film HTML carries no labels for the icons, so this mapping is not verified.

**The lesson:** QA.tech moved from a list-first app (2025) to a chat-first app (2026), and the lists stayed one click away. Proov's core loop is deterministic (URL → scan → verdict), so its centre of gravity should be the **report**. Chat can come later.

---

## 3. Screen by screen

### 3.1 Home / project dashboard (`app2026-01-home-dashboard.png`)
- **Header:** breadcrumb (project / Home), Free Plan pill, tabs **Overview** and **My items**.
- **Row of three equal cards** (grey panel, white inner tiles):
  1. **Recent Test Results.** Five rows. Each row has a bold name ("Analyze 24 failed CRM tests", "Nightly Smoke Suite"), a trigger subline (Chat Trigger / Scheduled / Manual Trigger), relative time, "6/6 tests" and a small status ring. Footer: "View All ›".
  2. **Insights.** Four KPI tiles (14 Test Results 30d · 146 Enabled Tests · 99% Success Rate · 3m 48s Avg Duration), then a smooth area chart with green passes and a thin red failure line. Footer: "More Insights ›".
  3. **Project Overview.** "Summary updated Aug 11 2026", two lines of AI summary, "Last crawled Aug 11 2026", a thumbnail of the site. Footer: "Edit Knowledge & Summary ›".
- **Centred chat composer** ("Type your request or question here…", a + attach button, a send button), with **four suggestion cards** with icons ("What is my current test coverage?", "How can I improve my test suite?", "Generate 5 tests for Notes", "How do I set up a test plan with a schedule?").
- Added in Sept 2026 ([changelog 2026-09-22](https://qa.tech/changelog/2026-09-22)):
  - "Ideas for you", which adapts to the project state, e.g. suggesting PR testing if GitHub is not connected.
  - "Connect your tools", with live integration status.
  - A **Set up with AI** button for new projects.
- **My items:** Test execution trend, Recent failures (up to 5), My test plans, My test cases. Each widget has an empty state ([Ownership](https://docs.qa.tech/core-concepts/ownership)).

### 3.2 Chat with canvas (`app2026-02` … `app2026-05`)
**Layout**
- Header: history icon, conversation title ("Analyze CRM test coverage"), "Started by cathy@acme.com", **Visit docs** at right.
- Left: the conversation (about 55–60% of the width, measured on `app2026-04`). Right: the **canvas**.
- The canvas has browser-style tabs: Tests, Pull Request and Todos open as pinned tabs, and a Todo can open as a closable tab with Solve in Chat / Mark Resolved / Complete With / Reject / Assign. The divider is draggable; double-click resets it ([changelog 2026-10-21](https://qa.tech/changelog/2026-10-21)).

**Composer** (`app2026-02-chat-new-conversation.png`)
- An empty state: "How can I help you?" with an icon tile.
- Attached files as chips (`product-spec · SPEC`, `user-flows · DOCS`).
- In the homepage mock-up (`app2026-12`):
  - context chips: Knowledge 8, Test data 6, Agent rules 4, Test config 3;
  - a PR context chip ("Checkout: saved cards #482");
  - an **Auto** model selector.

**Agent message anatomy** (`app2026-03-chat-crawl-inline-credentials.png`)
- "Thought for a few seconds ›" (collapsible reasoning).
- Plain-text narration.
- Tool lines: "Launched website analysis · Website Crawl, started just now · Start URL · Max Depth – 0".
- A result card with a page thumbnail ("Login | ACME Signal …/login?from=%2F").
- Right-aligned completion chips with check icons: "Site analysis complete", "Authenticated crawl complete".
- An **inline form** ("ACME Signal Login (new)": Username, Password, Save) followed by a green success callout ("Username + password credentials created").
- A progress line: "Re-running analysis · 18 pages crawled".

**Suggested tests** (`app2026-04-chat-suggested-tests-results-canvas.png`)
- Cards with a bold title, a scenario chip ("Companies", "Emails", "Notes"), a one-line description, "Show details ˅" and a black checkbox.
- Below them: "Here are the top tests I'd add…" and **Create selected tests · 6 selected**.

**Canvas test list**
- Grouped by scenario header (Authentication, Tasks, Contacts, Deals, Collections, Notes, Emails), each with an open-link arrow.
- Rows show a check icon, the name, a dependency subline ("↳ Login with valid credentials") and a status cell:
  - green **Succeeded** pill;
  - rose **Failed** box with the reason ("The deal detail page remained stuck in a loading state.");
  - amber **Pending**;
  - plain text "Created", "Going through", "Queued", "Running – sign in" and "Re-running after edit" (labels from the film text in [qatech-anim.html](https://qa.tech/qatech-anim.html) and [qatech-anim-auth.html](https://qa.tech/qatech-anim-auth.html)).
- Footer: Deselect All · Select All · "13 Tests Selected" · **Activate selected tests**.
- Empty state: "Created test cases will appear here."

**Triage in chat** (`app2026-05-chat-failure-triage-bug-vs-test-issue.png`)
- A summary card lists Passed (green check) and Failed (red ×), one line per test.
- One callout per failure: amber background for "Signup form validation – this is a test issue, not a bug." and rose for "Sign up – this looks like a genuine application bug."
- Then a "Test case updated" card listing the changed test with "3 changes", and the canvas row switches to "Re-running after edit".

**Other chat abilities**
- Approval cards for Custom MCP tools (expire after 4 minutes) ([AI Chat § Tool permissions](https://docs.qa.tech/core-concepts/ai-chat-assistant)).
- Inline flowcharts and sequence diagrams ([changelog 2026-09-11](https://qa.tech/changelog/2026-09-11)).
- Limitation: chat can only inspect runs it started ([AI Chat](https://docs.qa.tech/core-concepts/ai-chat-assistant)).

### 3.3 Test cases list (`app2025-01-test-cases-list-sidebar.png`)
**Layout**
- Title "Test Cases", with a Search field, **Add Test Case** (outline) and **Run Tests** (black) at the right.
- A single bordered table with columns Name / Status / Last Run / kebab.
- Rows are **scenario folders** with count badges ("3 test cases", "2 disabled"). Expanded folders show test rows with drag handles, an **Active** green pill and **Last Run as five coloured bars** (one per recent run).

**Docs and changelog additions**
- Default filter **Active only**, plus **Include drafts** ([Test drafts](https://docs.qa.tech/core-concepts/test-drafts)).
- Label filter ([changelog 2026-08-21](https://qa.tech/changelog/2026-08-21)) and **Owned by me** ([Ownership](https://docs.qa.tech/core-concepts/ownership)).
- A header checkbox that selects all ([changelog 2026-03-02](https://qa.tech/changelog/2026-03-02)).
- Bulk actions: Add to / Remove from Test Plan, archive, assign owner, change application, scenario, agent or config ([changelog 2026-01-12](https://qa.tech/changelog/2026-01-12), [2026-01-19](https://qa.tech/changelog/2026-01-19)).
- Drag tests into scenarios ([Creating Tests](https://docs.qa.tech/best-practices/creating-tests)).
- The row action is **Review** for drafts and **Edit** for active tests ([Test drafts](https://docs.qa.tech/core-concepts/test-drafts)).
- Search syntax: quoted phrases, OR, -exclude ([changelog 2026-08-27](https://qa.tech/changelog/2026-08-27)).

### 3.4 Test editor and run view (`app2026-07-test-run-live-tracer.png`, `app2026-08-test-result-assessment-report.png`, `app2025-02-test-editor-steps-tracer.png`)
- **Header:**
  - back arrow, test name with an edit pencil;
  - chips for scenario ("Tasks"), application ("● Web Application"), state ("Active") and result ("● Passed", or "● Running" during a run);
  - owner avatar, kebab, **Convert to draft**.
- **Column 1, Steps / Settings tabs:**
  - editable step cards with drag handles;
  - icon buttons for add, magic and chat;
  - a "Run options" disclosure;
  - a full-width **Run** button with a dropdown;
  - **Stop** during a run ([Creating Tests](https://docs.qa.tech/best-practices/creating-tests)).
- **Column 2, trace:**
  - one card per executed step, with an icon by action type (browser, cursor, search, document, flag) and a right-aligned timestamp (07:59:53);
  - an expanded card shows the agent's reasoning in grey ("I don't see an explicit 'Add Task' button… I'll click it to see…") and sub-actions ("Move mouse to Next Step button · 08:00:14");
  - the run ends in a **green card** ("The task was successfully created and verified…") with an "Output values" disclosure in monospace;
  - the "Open browser" step lists the environment, URL, Viewport 1280×800, User Agent, Locale, Timezone, Color Scheme and input values (film text, [qatech-anim-testrun.html](https://qa.tech/qatech-anim-testrun.html)).
- **Column 3, viewer:**
  - **during the run:** a live browser with a URL bar and a red "● Live" label, and a "Following live" pill;
  - **empty state:** "Run this test to watch the live browser and see the result";
  - **after the run:** the **Assessment Report**: a "Passed" pill, **Analyze in chat**, a summary paragraph with inline grey `Step 5` / `Step 4` chips, **KEY OBSERVATIONS** (bullets with step chips), **NOTES & HYPOTHESES**, **FINAL SCREENSHOT** and **VIDEO** thumbnails side by side.
- **Bottom dock:**
  - tabs Console · Network · Page · Test & Agent · Graph · Log;
  - Network has "Filter by URL, method, status, or type", an **Only errors** checkbox and the columns Time / URL / Status (green 200) / Method / Type / Duration;
  - placeholder: "Console & Network output is captured for every step. Open a tab to inspect."
- **Extras:**
  - an eye icon in the tracer highlights every interactive element the agent detected ([changelog: highlight interactive elements](https://qa.tech/changelog/highlight-interactive-elements-on-the-page));
  - network and console events for the current step are highlighted, and later steps are greyed out (`app2025-06-network-log-panel.png`, [changelog: improved logging](https://qa.tech/changelog/improved-network-and-console-logging));
  - a **Version History** panel ([Revision History](https://docs.qa.tech/test-features/revision-history)).

### 3.5 Test case result (`app2026-09-mobile-result-failed.png`, `app2025-03-test-result-steps-playback.png`)
- Breadcrumb "Home / Results / Run mIBuCv"; title "Add note to deal (mobile)", "Scenario: Mobile"; actions: avatar, kebab, **Edit Test Case**, **Rerun**.
- **KPI strip**, a single bordered row of seven cells, each with a small grey label over a value:
  - Result: ● Failed, red;
  - Classification: Positive, indigo;
  - Environments: ● Mobile App: Default, with "Default Android";
  - Outbound IP;
  - Started: 4 hours ago, 2m 49s;
  - **Last 5 Runs**: five red squares;
  - **Issues →**: "2 Critical", red.
- The **failing step** is a rose-bordered card with an alert icon ("The Deal Details screen lacked an 'Add Note' button or input field.") and Output values. Under it sits a **Fix in chat — Analyze issues with AI** card.
- The viewer has a **Before / After** toggle for each step, and mobile runs render inside a real device frame (`app2025-03`; film text "Before After" in [qatech-anim-mobile.html](https://qa.tech/qatech-anim-mobile.html)). A "Fix in chat" link that works without a run ID is noted in the [changelog 2026-04-10](https://qa.tech/changelog/2026-04-10-fix-in-chat-without-run-id).

### 3.6 Run page (Results → Run)
- Tabs:
  - **Analysis.** The default once the run finishes. While the agent is still working it shows what the agent is doing right now. When done, it shows the verdict, headline and sections ([regression review agent](https://docs.qa.tech/regression-testing/regression-review-agent), [changelog 2026-10-13](https://qa.tech/changelog/2026-10-13)).
  - **Grid.** Live tiles of each running test, in device frames on mobile. Finished tests play back as videos titled "Scenario / Test case", with the assessment summary beneath and **Play All** ([changelog 2026-09-17](https://qa.tech/changelog/2026-09-17-full-device-frames-in-the-run-grid), [2026-09-24](https://qa.tech/changelog/2026-09-24)).
  - **List.**
- Header: a **Review chat** link and **Re-run failed** ([changelog 2026-02-26](https://qa.tech/changelog/2026-02-26)).
- Filters for result, status, name and owner persist in the URL ([Tests and Results](https://docs.qa.tech/core-concepts/tests-and-results)).
- The 2025 version (`app2025-05-recent-results-failure-popover.png`):
  - a "Recent Results" table (ID, Test Plan, Trigger with avatar, Result "● 5 Passed ● 2 Failed", Duration);
  - a **hover popover** showing "7 Tests", a green/red proportion bar and the failed tests with one-line reasons ([changelog: quick summaries](https://qa.tech/changelog/quick-summaries-for-failed-tests)).

### 3.7 Test plans (`app2026-06-test-plans-list.png`, `app2025-04-test-plan-detail.png`)
- **List:**
  - subtitle "Groups of Test Cases that can be run as a unit. Trigger them over the API, on a schedule, or in the UI.";
  - Filters and **Create Test Plan**;
  - columns Name (with application chips) / Description / Tests / Schedules ("No schedules", "Weekly") / Last Run / Last Result ("37 Passed · 1 Failed · 1 Error", coloured).
- **Detail (2025):** an editable name, a description, **Run Tests**, an "Add test case" search, and rows with Active/Draft pills plus last-run bars. Schedules live under **Manage Schedules** ([Running Tests](https://docs.qa.tech/best-practices/running-tests)).

### 3.8 Pull requests (`app2026-10-pull-requests-list.png`, `app2026-11-pr-review-detail.png`, `app2026-13-pr-comment-network-issues.png`)
- **List:**
  - subtitle "Pull requests synced from GitHub, with QA.tech review results when available";
  - an All / Open / Merged / Closed segmented control, Filters, an **Only with reviews** toggle and search;
  - columns Title (with "#41 · Merged") / Repo / Author / **Review** (red bug count, amber improvement count, or "Running…") / Created;
  - a "Bug found & fixed" filter ([changelog 2026-09-03](https://qa.tech/changelog/2026-09-03)).
- **Detail:**
  - a **score circle** ("100") with the title, #37, an Open pill, author, repo, `feat/theme-toggle → main` and **View on GitHub**;
  - tabs **Review / Files changed / Conversation**;
  - a banner "No regressions found · Auto-triggered when deployment was ready" with Open conversation / GitHub;
  - SUMMARY prose with test names as indigo links;
  - **AREAS FOR IMPROVEMENT (2)** cards, each with a bulb icon and a category chip ("Ux");
  - **TESTS RUN (7)** rows with durations.
- The PR detail page also has ([changelog 2026-05-29](https://qa.tech/changelog/2026-05-29), [2026-10-19](https://qa.tech/changelog/2026-10-19)):
  - "Bugs Found" with severity labels;
  - "Was this review helpful?" (thumbs up or down plus a comment);
  - a GitHub-style timeline with "Previous reviews";
  - a sidebar with the score, classification and a **Low / Medium / High risk** badge.
- **On GitHub:** one sticky bot comment that starts with "QA.tech is executing…", then "Important · Looks good" (`app2026-13`). Visual PRs get up to three before/after screenshot pairs cropped to the changed area ([changelog 2026-09-25](https://qa.tech/changelog/2026-09-25)).

### 3.9 Coverage and knowledge graph (`app2025-13-coverage-flow-tree.png`, `app2025-09-knowledge-graph.png`, `docs-knowledge-graph--viewport.png`)
- **2026 map:**
  - opens on a zoomable map, with each application as a hub and its clusters arranged around it;
  - hover or click a node to see its details and a screenshot in an info card;
  - click two nodes to draw the route between them;
  - apps that have no pages yet offer **Crawl with AI** ([changelog 2026-09-30](https://qa.tech/changelog/2026-09-30));
  - a footer shows when the project was last crawled, which domains get mapped, crawl history, allowed domains and a graph reset ([Crawling](https://docs.qa.tech/core-concepts/crawling));
  - a timeline view tracks coverage over time ([changelog 2026-04-23](https://qa.tech/changelog/2026-04-23-coverage-available-to-all-users)).
- **Marketing coverage visual:** a flow tree of step cards, each with a duration and Passed (green) or Failed (red) (`app2025-13`).
- **Raw knowledge graph:** blue nodes are pages and purple nodes are interactions (`app2025-09`, [Knowledge Graph](https://docs.qa.tech/core-concepts/knowledge-graph)).
- **Crawl sessions:** each iteration shows a screenshot, source action, depth, found actions and an intent score ([Crawling](https://docs.qa.tech/core-concepts/crawling)).

### 3.10 Todos (`app2026-12-todo-and-coverage-trend.png`)
- Breadcrumb "Home / Todos / Unlock testing of the admin panel"; an icon plus the title; **● Open** (blue) and **⚠ Urgent** (rose) pills.
- An impact sentence: "38 PRs this month changed the admin panel, but agents can't sign in as an admin, so those changes ship untested."
- **Solve in Chat** (a dark button).
- A metric strip: **PRs affected 38 · Blocked tests 12 · Seen 19×**.
- "Recommended next step: The QA.tech agent can complete this for you in chat", followed by the planned items.
- Floating next to it: a **"% of changes tested 83%, +31 pts, from 52% in 12 weeks"** card with a line chart and a dotted "Goal 90%".
- **Rules:** one todo per need, and a match adds an occurrence instead of a duplicate ([regression review agent](https://docs.qa.tech/regression-testing/regression-review-agent)).

### 3.11 Issues
- **Issue page** ([Issues](https://docs.qa.tech/core-concepts/issues)):
  - severity and status;
  - first and last seen;
  - occurrences (run and URL);
  - Help (WCAG links);
  - **Ignore / Revert**;
  - **Create ticket**.
- **Homepage issue table mock-up** (`app2026-13`): columns Title / Severity / Type, with pills **Critical** (rose) and **Minor** (amber). Example rows: "color-contrast – time[datetime]: Contrast below WCAG 2 AA thresholds", "Test failed: … The test failed on step 3".

### 3.12 Insights (`app2025-07-insights-dashboard.png`)
- A date-range picker.
- Four KPI tiles: Run count, **Time saved** ("812h 15m"), Test execution count, Passed percentage.
- A **Test Execution Trend** chart (green area spikes) and an **Execution Time Distribution** chart with p95 ([changelog: test execution insights](https://qa.tech/changelog/test-execution-insights)).
- Time saved is an estimate from a freelancer benchmark ([Time Saved](https://docs.qa.tech/core-concepts/time-saved)).

### 3.13 Settings (`app2025-08-settings-configs.png`)
- A two-level left list: **Project** (General, Configs, Integrations, Network, Inbox) and **Organization** (General, Members, Projects, Subscription, Connections).
- Content in cards. "Configs" is a table (Name / Type) with **Add config**, plus a read-only "System provided configs" table (Single use Test Email Address, Email for Magic Link Login, Project e-mail address).
- **Device preset form** (`app2025-12-device-preset-form.png`):
  - Desktop / Tablet / Mobile segmented cards;
  - Locale and Timezone selects;
  - Resolution and User Agent rows with **Override** toggles;
  - collapsible Custom Headers and Advanced.

### 3.14 Outside the app
- **Run-completion notifications** (Slack, email, Teams): status, plan, start and duration, total/failed/error counts, **up to 5 failed tests with reasons**, and a results link.
- **Weekly summary email:** Mondays 06:00 CET ([Notifications](https://docs.qa.tech/core-concepts/notifications)).
- **PR notifications** carry the verdict ("no regressions found / a specific regression / could not be verified") with **Open PR** and **Open review** ([changelog 2026-09-16](https://qa.tech/changelog/2026-09-16)).
- **SVG status badges** per plan ([Status Badges](https://docs.qa.tech/integrations/status-badges)).

---

## 4. Flows

### 4.1 From "add my site" to first results
**Self-serve (2026)**
1. **Sign up** with GitHub, Google or email ([changelog 2026-04-16](https://qa.tech/changelog/2026-04-16-new-onboarding)).
2. **Onboarding wizard.** It connects GitHub and you pick a repo, "so PR testing works on day one". Vercel password protection is detected and you get bypass instructions (same source).
3. **Project home**, where **Set up with AI** opens the chat ([changelog 2026-09-22](https://qa.tech/changelog/2026-09-22)).
4. **Chat:**
   - type a goal (`app2026-02`);
   - the agent crawls with Max Depth 0 and hits the login wall;
   - it asks for credentials in an **inline form** and saves a config;
   - it reruns the crawl ("18 pages crawled") (`app2026-03`).
5. **Suggested tests:** you tick the ones you want and click **Create selected tests**. They appear in the canvas, run, and get Succeeded, Failed (with a reason) or Pending (`app2026-04`). Tests created during onboarding are **activated** so the first suite run has content ([Test drafts](https://docs.qa.tech/core-concepts/test-drafts)).
6. **Next:** "Activate selected tests" and a test plan with a schedule (suggestion card in `app2026-01`).

**How long it takes**, per QA.tech:
- "start testing in minutes" (homepage text, [qa.tech](https://qa.tech));
- "over 20 tests in under 30 minutes" ([changelog: AI-suggested test cases](https://qa.tech/changelog/ai-suggested-test-cases), 2025);
- "Most teams have a stable set of tests running within days" ([pricing FAQ](https://qa.tech/pricing)).

The sales-led path is longer:
- Growth and Enterprise get a "Guided PoC" ([pricing](https://qa.tech/pricing));
- the POC checklist lists network access at "1-5 days (IT)", test accounts at "Hours", test data at "Hours-days", and project setup at "Minutes-hours" ([POC checklist](https://docs.qa.tech/getting-started/poc-setup-checklist)).

**Hypothesis:** for a public site with one login, the realistic self-serve time to first results is 15–45 minutes (crawl, then generate, then the first run of about 10 tests, at "2–5 seconds" per reasoning step ([Agent Cache](https://docs.qa.tech/core-concepts/agent-cache))). The film compresses it into 30 seconds.

**What Proov should take from this:** Proov needs no account, no repo and no test generation before the first verdict, and the UI should advertise exactly that. The QA.tech pattern worth copying is to **ask for the missing thing at the moment it blocks, inline** (credentials form → save → automatic re-run), instead of in a settings page.

### 4.2 Run → review → fix
1. **Trigger:** Run Tests (Home or Test Cases), a single **Run Test** / **Run w. Dependencies**, a schedule, CI, the API or chat ([Running Tests](https://docs.qa.tech/best-practices/running-tests)).
2. **Watch:** the Grid with live tiles (§3.6), or the live browser inside a test (§3.4).
3. **Wait for the review:** notifications and CI status wait for it ([regression review agent](https://docs.qa.tech/regression-testing/regression-review-agent)).
4. **Read:** the Analysis tab gives the verdict and sections. Open a failing test result for the KPI strip, the failing step card and the Assessment Report.
5. **Fix:**
   - Fix in chat / Analyze in chat (with the context prefilled);
   - the chat edits the test, shows a diff and reruns it (`app2026-05`);
   - or export a ticket: "[iss_abc] title", with summary, intent, steps, what went wrong, evaluator notes, evidence and a link ([Issues](https://docs.qa.tech/core-concepts/issues)).

### 4.3 Blocker → Todo → solved
1. The review agent files a Todo for a need only a person can fix.
2. The Todo shows its impact counts.
3. **Solve in Chat:** the chat collects the credentials or data inline.
4. The tests are unblocked: "Thanks! 12 tests are unblocked. Coverage is up for everyone." (homepage mock-up text, [qa.tech](https://qa.tech)).

### 4.4 PR review
1. Open a PR. QA.tech posts a sticky comment at once, and later the verdict ([changelog 2026-05-28](https://qa.tech/changelog/2026-05-28), [GitHub PR testing](https://docs.qa.tech/pr-testing/github)).
2. In the app, the PR list row shows bug and improvement counts.
3. The detail page has the score, summary, areas for improvement, tests run and risk badge (§3.8).
4. Merge-gate check on GitHub.

### 4.5 How an agent run is shown
| Layer | Where | Source |
|---|---|---|
| Plan (steps) | Left column, editable | `app2026-07`, `app2026-08` |
| Live browser | Right column, "● Live", "Following live" | `app2026-07` |
| Step trace with reasoning and sub-actions, with timestamps | Middle column | `app2026-08` |
| Per-step screenshot, Before/After | Viewer toggle | `app2025-03`, `app2026-09` |
| Final screenshot and video | Assessment Report | `app2026-08` |
| Console / Network / Page / Test & Agent / Graph / Log | Bottom dock | `app2026-08`, `app2026-09` |
| Agent-vision overlay | Eye icon in the tracer | [changelog](https://qa.tech/changelog/highlight-interactive-elements-on-the-page) |
| Whole-run grid with videos, Play All | Run page, Grid tab | [changelog 2026-09-24](https://qa.tech/changelog/2026-09-24) |

### 4.6 How a bug is presented, by surface
1. **Inline in the canvas list:** a rose "Failed" box with a one-sentence reason (`app2026-04`).
2. **Failing step card:** rose, with an alert icon, at the point of failure (`app2026-09`).
3. **Assessment Report:** summary with step chips, observations, hypotheses and evidence (`app2026-08`). The API adds `confidence`, expected vs actual, and `issues[]` with severity and category ([Get run test case](https://docs.qa.tech/api-reference/runs/get-run-test-case)).
4. **Chat triage callout:** "genuine application bug" vs "test issue, not a bug" (`app2026-05`).
5. **Run Analysis:** "Issues" holds one entry per root cause, as expected vs actual ([regression review agent](https://docs.qa.tech/regression-testing/regression-review-agent)).
6. **Issue page:** severity, first and last seen, occurrences, Ignore ([Issues](https://docs.qa.tech/core-concepts/issues)).
7. **PR review:** "Bugs Found" with severity labels ([changelog 2026-05-29](https://qa.tech/changelog/2026-05-29)).

### 4.7 Status and verdict vocabulary
| Object | Values | Presentation | Source |
|---|---|---|---|
| Test result | PASSED / FAILED / SKIPPED | Pill or dot: green, rose, grey | [Tests and Results](https://docs.qa.tech/core-concepts/tests-and-results), `app2026-08`, `app2026-09` |
| Run status | INITIATED / RUNNING / COMPLETED / ERROR / CANCELLED | Separate from result | same |
| Error class | product, agent, platform, external | "Why did this run error" | [changelog 2026-02-04](https://qa.tech/changelog/2026-02-04-why-did-this-run-error) |
| Test state | Active / Draft / Archived | Green "Active" pill | [Test drafts](https://docs.qa.tech/core-concepts/test-drafts), `app2025-01` |
| Canvas row | Created, Going through, Queued, Running – x, Succeeded, Failed + reason, Pending, Re-running after edit | Text, spinner, pills | film text ([anim](https://qa.tech/qatech-anim.html), [auth](https://qa.tech/qatech-anim-auth.html)) |
| Run review | **Verified / Needs attention / Broken** + headline | Analysis tab | [regression review agent](https://docs.qa.tech/regression-testing/regression-review-agent) |
| PR | Score 0–100 circle; no regressions / regression / could not be verified; risk Low/Medium/High | Detail header | `app2026-11`, [changelog 2026-09-16](https://qa.tech/changelog/2026-09-16), [2026-10-19](https://qa.tech/changelog/2026-10-19) |
| Issue | CRITICAL / MAJOR / MINOR; ACTIVE / IGNORED | Rose and amber pills | [Issues](https://docs.qa.tech/core-concepts/issues), `app2026-13` |
| Todo | Open, Urgent; Mark Resolved / Reject | Blue and rose pills | `app2026-12`, [changelog 2026-10-21](https://qa.tech/changelog/2026-10-21) |
| History | Last 5 runs | Five squares or bars | `app2026-09`, `app2025-01` |
| Audit (sales offer) | Letter grade + score "B+ 81/100", critical/major/minor counts, per-area grades | Card | `product-quality-audit--viewport.png` |

---

## 5. Visual design language

### 5.1 Two languages
- **The marketing site** (`home--full.png`, `product--full.png`, `pricing--viewport.png`):
  - an off-white background;
  - fonts **Geist** and **Geist Mono**, used for uppercase spaced eyebrow labels such as "TRUSTED BY…" and "QUALITY AUDIT" (font families in the site CSS `qa.tech/assets/index-*.css`);
  - one **lime highlight #EAFF81**, used 19 times in the same CSS, behind headline words, on the selected hero tab and on "POPULAR";
  - black pill CTAs, bordered grid cells, dither and ASCII decoration, and a dark film backdrop.
- **The app** (the films and `app2025-*`):
  - **Inter** 400–800 (Google Fonts link in [qatech-anim.html](https://qa.tech/qatech-anim.html));
  - white and very light grey surfaces;
  - one indigo brand colour.
- **The two do not share an accent:** lime is marketing-only.

### 5.2 App colour tokens (from the `:root` of the film CSS in [qatech-anim.html](https://qa.tech/qatech-anim.html) and [qatech-anim-auth.html](https://qa.tech/qatech-anim-auth.html))
`--ink #0b1220`, `--muted #667085`, `--line #e7e9ef`, `--brand #4f46e5`, `--ok #16a34a` on `--okbg #e8f6ee`, `--fail #e11d48` on `--failbg #fdecf0`, `--pend #b45309` on `--pendbg #fdf3e3`, `--send #0b0f19` (primary button), panel `#f7f8fa`/`#f7f8fb`. Faint text: `#98a2b3`, `#94a0b8`.

### 5.3 Layout, grid and density
- **Icon rail.** Fixed width. The film draws it at 112px on a 2560px-wide canvas (`.rail{width:112px}`, `.viewport{width:2560px}` in [qatech-anim.html](https://qa.tech/qatech-anim.html)). **Hypothesis:** that is about 56px in the real app, if the films are drawn at 2× of a 1280px window.
- **Split panes** instead of pages: chat about 60 / canvas 40; result about 19 / 22 / 59 (steps / trace / viewer), measured on `app2026-04` and `app2026-08`.
- **Density.** Medium-dense: rows are one line plus a grey subline, and timestamps sit right-aligned in small grey text. In the film CSS, body copy is 25–26px on the 2× canvas (`.tname`, `.atext`). **Hypothesis:** that is about 12.5–13px body text and about 10.5px meta text in the app.
- **Cards and borders.** Cards have about 12–16px radius (film: 24–32px at 2×), 1px hairline borders, almost no shadow inside the app, and grey panels holding white tiles (`app2026-01`).
- **KPI strips.** A bordered row of equal cells, small grey label over value (`app2026-09`, `product-quality-audit--viewport.png`).

### 5.4 Iconography, motion and charts
- **Icons:** thin 1.5px outline icons for actions and step types (cursor, search, document, flag, bulb, folder). **Hypothesis:** Lucide or a similar set.
- **Motion** (film CSS):
  - chat messages fade and slide up 12px over 300ms (`.msg{opacity:0;transform:translateY(12px);transition:opacity .3s,transform .3s}`);
  - pressed buttons scale to 0.96 (`.draftbtn.press{transform:scale(.96)}`);
  - spinners on running rows, a blinking caret, and a red "Live" dot.
  - **Hypothesis:** the live app uses the same restrained motion.
- **Charts:** a soft green area for passes with a thin red failure line (`app2026-01`), a p95 duration curve (`app2025-07`), a coverage line with a dotted goal (`app2026-12`), last-N squares or bars (`app2026-09`, `app2025-01`) and a status proportion bar (`app2025-05`).
- **Tables vs cards:**
  - tables for collections: tests, plans, PRs, network log, results;
  - cards for anything an agent wrote: suggestions, triage, areas for improvement, assessment.

### 5.5 What to copy and what not to
- **Copy:**
  - the three-column result;
  - the KPI strip;
  - last-5 squares;
  - pastel status pills;
  - the bottom evidence dock with "Only errors";
  - inline forms that unblock work;
  - impact metrics on to-dos;
  - one accent colour;
  - URL-persisted filters.
- **Do not copy:**
  - a chat-first home (Proov's home must work without an AI key);
  - Test Plans and PR pages before Phase 4;
  - icon-only navigation as the default. Proov is bilingual and new, so labels matter. Collapse to icons only on demand.

### 5.6 Mapping to Proov's all-black theme
Proov's existing tokens are in `apps/api/public/dashboard.html` `:root`, and the design direction is in [05-design-system.md](../../05-design-system.md).

| Role | QA.tech (light) | Proov black (token) |
|---|---|---|
| Page | `#fff` | `--bg #000` |
| Panel / card group | `#f7f8fb` | `--surface #0a0a0b` |
| Tile / raised | `#fff` with border | `--raised #111114` |
| Hairline | `#e7e9ef` | `--border #1c1c21`, `--hair #141418` |
| Text | `#0b1220` | `--text #f4f4f6` |
| Secondary | `#667085` | `--muted #8b8b95` |
| Faint / meta | `#98a2b3` | `--faint #5c5c66` |
| Primary button | `#0b0f19` bg, white text | **Invert:** `--accent #fafafa` bg, `#000` text |
| Link / selected / brand | `#4f46e5` | `--blue #7aa2ff` (the only chromatic accent) |
| Pass / Ready | `#16a34a` on `#e8f6ee` | `--ok #2fd389` text on `rgba(47,211,137,.12)` fill, 1px `rgba(47,211,137,.28)` border |
| Fail / Not ready / S1–S2 | `#e11d48` on `#fdecf0` | `--bad #ff5f6d` on `rgba(255,95,109,.12)` |
| Pending / Ready with risks / S3 | `#b45309` on `#fdf3e3` | `--risk #f5b23d` on `rgba(245,178,61,.12)` |
| Live dot | red | `--bad`, pulsing (respect `prefers-reduced-motion`) |
| Marketing highlight | lime `#EAFF81` | not used in the app |

On black:
- Never use pure-white text on a pastel fill. Use tinted fills at 10–14% alpha with the saturated token as text.
- Use elevation through lighter surfaces (`--surface` → `--raised`), not shadows.
- Charts use `--ok`/`--bad` lines over a 10% fill.
- Keep Inter plus IBM Plex Mono (already in the tokens), and add IBM Plex Sans Arabic for RTL as [05-design-system.md](../../05-design-system.md) proposes.

---

## 6. Logic and features Proov does not have yet

"Has today" is based on `apps/api/public/dashboard.html`:
- nav: Scans, Projects, Monitors, Recurring issues;
- scan tabs: Findings, Pages, Checklist, Coverage;
- verdict chips Ready / Ready with risks / Not ready;
- a to-do list;
- score tiles;
- exports, share links and monitors.

It is also based on [README.md](README.md). Proov's browser session already records console messages and responses (`packages/browser/src/session.ts` lines 115–122), and findings carry evidence of type video, trace, HAR, screenshot, DOM, cURL or network (`packages/core/src/finding.ts` line 30).

"Deterministic" means it can be built with no AI key. "Claude" means it needs the agent.

| # | Feature (QA.tech source) | Why users care | Build | Priority |
|---|---|---|---|---|
| 1 | **Run summary tab with a verdict headline and sections**: QA.tech's Analysis tab: verdict, one-line headline, Issues / Setup not a code bug / Flaky / Tests to update ([regression review agent](https://docs.qa.tech/regression-testing/regression-review-agent)) | People read one verdict and a reason, not a list of findings. Proov's verdict reasons exist, but they render as a `<br>` list | Deterministic. Map to Blocking bugs / Needs review / What we need from you / Not covered / Fixed since last scan; the headline is templated ("2 blocking bugs on checkout · 46 pages verified") | **P0** |
| 2 | **Finding detail as an assessment card**: summary with step references, key observations, notes and hypotheses, final screenshot and video (`app2026-08`) | Trust: every claim points at its evidence | Deterministic for detector findings (rule text, expected vs actual, screenshots, reproductions n/n, "Why this might not be a bug" from `doubts.ts`). Flow findings need Claude (Phase 2a) | **P0** |
| 3 | **Evidence dock**: Console / Network / Page(DOM) / Log tabs, "Only errors", status-coloured network table, Copy as cURL, current-step highlight (`app2026-08`, `app2025-06`) | Developers reproduce bugs here | Deterministic. The data is already captured | **P0** |
| 4 | **KPI strip on a scan and on a finding**: Result, Environment (viewport, locale), Outbound IP, Started/duration, Last 5 scans, Issues → (`app2026-09`) | One glance shows what and when | Deterministic | **P0** |
| 5 | **Live scan canvas**: per-page rows that move through Queued → Testing → Verifying → Verified / Needs review / Untestable, with a live screenshot of the current page and stage progress (`app2026-04`, `app2026-07`) | Waiting feels like progress, and early bugs show up early | Deterministic (Playwright screenshots on an interval; the pipeline stages already exist) | **P0** |
| 6 | **Two-tone triage callouts**: "genuine application bug" (rose) vs "not a bug: …" (amber) (`app2026-05`) | Makes "only verified bugs" visible | Deterministic for Proov's Needs-review and doubts. An LLM explanation needs Claude | **P0** |
| 7 | **Actionable to-dos**: impact counts (pages blocked, seen ×), Open/Urgent, an inline resolution form (test account, staging URL, domain verification), automatic re-run of the blocked pages (`app2026-12`, `app2026-03`) | Turns "not covered" into a next step | Deterministic. Store credentials **encrypted**; QA.tech admits plaintext ([Configs](https://docs.qa.tech/core-concepts/configs)) | **P0** |
| 8 | **Finding lifecycle across scans**: first and last seen, occurrences, Ignore / Revert, export ticket with an ID prefix ([Issues](https://docs.qa.tech/core-concepts/issues)) | Agencies track fixes across re-scans | Deterministic (fingerprint and `historyStatus` exist) | P1 |
| 9 | **Last-N history squares and trend**: per site, per page, per finding (`app2025-01`, `app2026-01`) | Shows flakiness, regressions and progress | Deterministic (scan history plus monitors) | P1 |
| 10 | **Before/after compare**: per finding between scans and per page (`app2025-03`, [changelog 2026-09-25](https://qa.tech/changelog/2026-09-25)) | Proves a fix; "Fixed since last scan" becomes visual | Deterministic (stored screenshots) | P1 |
| 11 | **Coverage map**: pages clustered by template, nodes coloured by status, screenshot on hover, path between two nodes ([changelog 2026-09-30](https://qa.tech/changelog/2026-09-30)) | Shows that the whole site was looked at | Deterministic (crawl graph plus `plan.ts` patterns) | P1 |
| 12 | **Run-context disclosure**: viewport, user agent, locale, timezone, colour scheme and input values per run (testrun film "Open browser" step) | Reproducibility and trust; ar/en locales | Deterministic | P1 |
| 13 | **"Ideas for you" on home**: state-aware next steps (verify domain → active checks, add monitor, connect Slack) ([changelog 2026-09-22](https://qa.tech/changelog/2026-09-22)) | Guides first-time users with no tour | Deterministic rules | P1 |
| 14 | **Command palette (Cmd/Ctrl+K)**: jump to site, scan or finding; copy IDs ([changelog 2026-06-30](https://qa.tech/changelog/2026-06-30)) | Fast for power users; matches the Linear direction in 05-design-system | Deterministic | P1 |
| 15 | **Report feedback**: "Was this report helpful?" plus a comment ([changelog 2026-05-29](https://qa.tech/changelog/2026-05-29)) | Feeds the experience library and calibration | Deterministic | P2 |
| 16 | **Insights page**: scans in 30 days, pages verified, pass rate, average duration, bugs found and fixed, time saved (`app2025-07`) | Shows ROI to agency clients | Deterministic | P2 |
| 17 | **Video per page or flow, plus a grid with Play All** ([changelog 2026-09-24](https://qa.tech/changelog/2026-09-24)) | Fast visual review | Deterministic (Playwright video); costs storage | P2 |
| 18 | **Agent-vision overlay**: highlight the elements the scanner found and clicked ([changelog](https://qa.tech/changelog/highlight-interactive-elements-on-the-page)) | Explains "untested" controls | Deterministic (`exercise.ts` element list) | P2 |
| 19 | **"Ask about this finding" / "Fix in chat"** (`app2026-09`, `app2026-08`) | Follow-up questions without leaving the report | **Claude** | P2 |
| 20 | **Plain-English flows with step trace and reasoning** (§3.4) | Login and checkout coverage | **Claude** (Phase 2a in the roadmap) | P1 (reserve the UI slot now) |
| 21 | **Notifications that carry the verdict and the top 5 findings with a link** ([Notifications](https://docs.qa.tech/core-concepts/notifications)) | Readable without opening the app | Deterministic. **Hypothesis:** the current Proov alert body needs this check | P2 |
| 22 | **PR reviews page and risk badge** (§3.8) | CI users | Deterministic list; Claude for the review | P2 (Phase 4) |
| 23 | **Ownership / assignee per finding and site** ([Ownership](https://docs.qa.tech/core-concepts/ownership)) | Agencies split work | Deterministic | P2 |
| 24 | **Plan / usage pill** ("Free Plan") and usage meter (`app2026-01`) | Clarity on limits | Deterministic | P2 |

---

## 7. Recommended Proov dashboard (black theme)

### 7.1 Principles
1. **The report is the product.** Every screen leads into the scan report or comes out of it.
2. **Verdict first, evidence one click away**, using QA.tech's structure (headline → sections → finding → evidence dock).
3. **Deterministic by default.** Nothing on the main path needs the Claude key. AI surfaces such as "Ask" and flows get reserved slots that stay hidden until the key exists.
4. **Arabic and English are equal.** Use logical CSS and mirror the whole layout in RTL. Isolate URLs, numbers and code with `dir="ltr"`, as [05-design-system.md](../../05-design-system.md) requires.
5. **One accent.** Black surfaces, white primary buttons, `--blue` for selection and links, and status colours only for status.

### 7.2 Navigation
A **labelled left sidebar** (240px, collapsible to a 56px rail, on the right in RTL), with:
- **Home**: URL box and overview;
- **Sites**: the existing Projects, renamed;
- **Scans**;
- **Findings**: across all sites, with lifecycle;
- **Monitors**;
- **Recurring issues**;
- a divider, then **Settings**;
- footer: Docs, Bot page, language switch EN/ع, account.

Top bar:
- breadcrumb (Site / Scan / Finding);
- **Cmd+K**;
- a **Scan a URL** button on every page (opens a modal with the URL, Quick/Standard/Deep presets and the plan preview);
- a plan pill.

### 7.3 Screens
**A. Home**
- A hero URL box ("Paste a website URL", with Quick, Standard and Deep segmented below it).
- **Recent scans** table: site, verdict chip, score, bugs S1–S4 as tiny counts, last-5 squares, time.
- **Needs your action**: to-do cards with impact counts.
- **Ideas for you**: deterministic rules.
- **Monitors**: status rows.
- Empty state: one sentence ("Paste a URL to get a verified go-live verdict in minutes") over the URL box. There is no illustration.

**B. Live scan** (replaces the current progress screen)
- **Stage stepper:** Discover → Test pages → Verify → Verdict, with the current stage pulsing.
- **Left:** the page list as a canvas, grouped by template, with a status per row (Queued / Testing / Verifying / Verified ✓ / Needs review / Untestable + reason) and a found-bug counter per row.
- **Right:** a live screenshot of the current page in a phone or desktop frame, with "● Live".
- **Bottom:** a monospace log and counters.
- Leaving the page is safe ("keeps running"; that copy already exists).

**C. Scan report**, the core screen, opening on **Summary**:

```
┌ Breadcrumb: Sites / example.com / Scan 29 Oct 14:02 ─────────── [Run again] [Share] [Export ▾] [Monitor] ┐
│ ⬤ NOT READY   "2 blocking bugs on checkout · 46 of 48 pages verified"            ( 72 )  score ring     │
├ KPI strip ─────────────────────────────────────────────────────────────────────────────────────────────┤
│ Verdict | Bugs S1 2 · S2 1 · S3 4 · S4 6 | Needs review 3 | Pages 46/48 | Since last: 5 fixed · 2 new | │
│ Duration 6m 12s | Engines Chromium · WebKit | Viewports 11 | Locales ar · en | Last 5 ■■■□■           │
├ Tabs: Summary · Findings 13 · Pages 48 · Checklist · Coverage · Activity ───────────────────────────────┤
│ Summary: Why this verdict (blocking rules, linked) │ What we need from you (to-do cards + inline form) │
│          Blocking bugs (cards)                     │ Not covered (reasons)                             │
│          Needs review (amber "might not be a bug") │ Fixed since last scan (before/after thumbnails)   │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

**D. Findings tab: list plus detail split** (like QA.tech's result columns)
- **Left (about 380px):** a filterable list with segmented filters Bugs / Needs review / Accepted, then severity, category and page. Each row shows a severity pill, title, page path and last-5 squares. Filters persist in the URL.
- **Right, the finding detail:**
  - **Header:** title; pills for severity, category, "Verified · reproduced 2/2" and new/returning; actions Copy fix prompt, Accept risk, Dispute, Export issue, Copy link.
  - **Assessment card:** what happened · expected · actual · why it matters · *why this might not be a bug* (amber) · first/last seen · occurrences.
  - **Evidence:** a screenshot pair (phone | desktop) with a Before/After toggle against the last scan; video if one exists.
  - **Steps to reproduce:** numbered, with timestamps and screenshot thumbnails per step.
  - **Evidence dock** (bottom, resizable): Console · Network · DOM · cURL · Log, with "Only errors" and a status-coloured network table.

**E. Pages tab**
- Grid or table toggle.
- Cards show phone and desktop thumbnails, a status pill and a finding count. Clicking a card opens a page drawer with its findings and evidence.
- **Coverage tab:** the map view (P1), with template clusters and status-coloured nodes.

**F. Site (project) page**
- Overview: the latest verdict, a score trend chart, last-N scans, open findings by severity, to-dos.
- Tabs: Scans · Findings · Monitor · Settings. Settings covers domain verification, test accounts (encrypted), notifications and share links.

**G. Findings (global)**
- One table across sites, with the lifecycle (first/last seen, occurrences, status Open / Accepted / Disputed / Fixed) and bulk export.

**H. Monitors and Recurring issues**
- Keep the current content, restyled as tables with last-5 squares and a verdict-change badge.

### 7.4 Components to build once
- `VerdictBadge` (Ready / Ready with risks / Not ready, in large and chip sizes).
- `ScoreRing`.
- `SeverityPill` S1–S4.
- `StatusPill`: tinted fill.
- `HistorySquares`: last N.
- `KpiStrip`.
- `StageStepper`.
- `PageRow` with a live status.
- `FindingRow`.
- `AssessmentCard`.
- `DoubtCallout`: amber.
- `TodoCard`: impact counts, an inline form, "Re-run blocked pages".
- `ScreenshotPair` with Before/After.
- `EvidenceDock` with tabs and "Only errors".
- `NetworkTable`.
- `StepList`: timestamps and thumbnails.
- `Drawer`.
- `SplitPane`: remembers its width, as QA.tech's canvas does ([changelog 2026-10-21](https://qa.tech/changelog/2026-10-21)).
- `CommandPalette`.
- `Toast`.
- `EmptyState`: one sentence.
- `UrlScanBox`: presets and plan preview.

Every component uses logical properties and `<bdi>` for URLs and numbers.

### 7.5 Visual spec (black)
- **Typography:** Inter, 13px body, 12px meta, 15px section titles and 22–28px page titles; tabular numerals for counts; IBM Plex Mono for URLs and logs.
- **Spacing:** 8px base; 16px card padding; 12px radius on cards and 999px on pills; 1px `--border`.
- **Density:** 36–40px table rows; one line plus a `--muted` subline.
- **Colour:** see §5.6. White primary buttons; `--blue` only for focus, selection and links.
- **Motion:** 150–300ms fades and 8–12px slides on new rows and messages, a pulsing live dot, and none of it when reduced motion is requested.
- **Charts:** a single-hue area in `--ok`, with failures as a `--bad` line, a dotted goal line and no gridline clutter.

### 7.6 What not to build now
- A chat-first home (needs Claude).
- Test plans and an editable suite (Proov is a report product; see [README § Where not to compete](README.md#where-not-to-compete)).
- PR pages before Phase 4.
- Icon-only navigation as the default.

---

## Appendix: screenshot index

All files are in [qa-tech-ux/](qa-tech-ux/).

**2026 app (frames of QA.tech's HTML replicas)**
| File | Shows | Film |
|---|---|---|
| `app2026-01-home-dashboard.png` | Home: Recent results, Insights KPIs and chart, AI project summary, chat box, suggestion cards | [auth](https://qa.tech/qatech-anim-auth.html) t=0 |
| `app2026-02-chat-new-conversation.png` | Empty chat "How can I help you?" with file chips | [coverage](https://qa.tech/qatech-anim.html) |
| `app2026-03-chat-crawl-inline-credentials.png` | Crawl hits the login wall, inline credentials form, success callout | coverage |
| `app2026-04-chat-suggested-tests-results-canvas.png` | Suggested test cards, plus a canvas with Succeeded / Failed + reason / Pending | coverage |
| `app2026-05-chat-failure-triage-bug-vs-test-issue.png` | Passed/Failed summary; "test issue, not a bug" vs "genuine bug"; test edited and rerun | auth t=22s |
| `app2026-06-test-plans-list.png` | Test Plans table with last-result counts | auth t=28s |
| `app2026-07-test-run-live-tracer.png` | Steps, live trace with reasoning, live browser | [testrun](https://qa.tech/qatech-anim-testrun.html) t=14s |
| `app2026-08-test-result-assessment-report.png` | Assessment Report, final screenshot, video, network dock | testrun t=28s |
| `app2026-09-mobile-result-failed.png` | Result KPI strip, failing step card, Fix in chat, device frame | [mobile](https://qa.tech/qatech-anim-mobile.html) t=16s |
| `app2026-10-pull-requests-list.png` | PR list with review counts | [pr](https://qa.tech/qatech-anim-pr.html) |
| `app2026-11-pr-review-detail.png` | PR review: score circle, summary, areas for improvement, tests run | pr |
| `app2026-12-todo-and-coverage-trend.png` | Todo with impact metrics, chat context chips, coverage trend | [homepage](https://qa.tech) |
| `app2026-13-pr-comment-network-issues.png` | GitHub bot comment, network filter, issues table with severity | homepage |

**2025 app (real screenshots)**
| File | Shows | Source |
|---|---|---|
| `app2025-01-test-cases-list-sidebar.png` | Labelled sidebar IA and Test Cases table | [changelog](https://qa.tech/changelog/duplicate-tests-with-ease) |
| `app2025-02-test-editor-steps-tracer.png` | Editor: steps, recording, tracer tabs | [Creating Tests](https://docs.qa.tech/best-practices/creating-tests) |
| `app2025-03-test-result-steps-playback.png` | Result header, steps, playback with Before/After | [Email Inbox](https://docs.qa.tech/test-features/email-inbox) |
| `app2025-04-test-plan-detail.png` | Test plan detail with Active/Draft and history bars | [changelog](https://qa.tech/changelog/test-plans) |
| `app2025-05-recent-results-failure-popover.png` | Results table and failure popover | [changelog](https://qa.tech/changelog/quick-summaries-for-failed-tests) |
| `app2025-06-network-log-panel.png` | Console/Network/Page/Test & Agent dock, "Only errors" | [changelog](https://qa.tech/changelog/improved-network-and-console-logging) |
| `app2025-07-insights-dashboard.png` | Insights KPIs, trend, p95 | [solutions/ctos](https://qa.tech/solutions/ctos) |
| `app2025-08-settings-configs.png` | Settings nav and Configs | [Configs](https://docs.qa.tech/core-concepts/configs) |
| `app2025-09-knowledge-graph.png` | Knowledge graph (pages blue, interactions purple) | [Knowledge Graph](https://docs.qa.tech/core-concepts/knowledge-graph) |
| `app2025-10-suggested-tests-add-selected.png` | AI-suggested tests with statuses, Add Selected Tests | [solutions/qa-testers](https://qa.tech/solutions/qa-testers) |
| `app2025-11-reproduce-bug-modal.png` | "Reproduce a Bug" modal | [changelog](https://qa.tech/changelog/bug-reproduction-made-effortless) |
| `app2025-12-device-preset-form.png` | Device preset form | [changelog](https://qa.tech/changelog/e2e-testing-across-every-screen-size) |
| `app2025-13-coverage-flow-tree.png` | Coverage flow tree (pass/fail per step) | [solutions/ctos](https://qa.tech/solutions/ctos) |
| `app2025-14-detected-tests-wizard.png` | Detected tests, two-step wizard | [changelog](https://qa.tech/changelog/see-and-request-tests) |

**Marketing and docs pages (Playwright, 1440×900)**: `home--viewport.png`, `home--full.png`, `product--viewport.png`, `product--full.png`, `product-pr-testing--full.png`, `solutions-qa-testers--full.png`, `pricing--viewport.png`, `pricing--full.png`, `product-quality-audit--viewport.png`, `product-quality-audit--full.png`, `docs-knowledge-graph--viewport.png`.
