# Running Proov locally

Everything runs on your machine — no cloud needed.

## Prerequisites

- Node 20+ (CI uses 22; Playwright 1.62 needs 20+) and pnpm 9 (`corepack enable`)
- Playwright 1.62.1 everywhere: the last release with browsers for Ubuntu 20.04 (1.63 dropped it). Move to the newest once the machine is on a newer Ubuntu; CI and the servers already are
- Docker + Docker Compose

## One command

```bash
pnpm install
pnpm dev
```

`pnpm dev` creates `.env` from `.env.example` if missing, starts Postgres + SeaweedFS (S3 storage) + Mailpit, applies migrations, checks the browsers (Playwright downloads what its version is missing: Chromium; WebKit — Safari's engine — and Firefox for the extra-browser checks; WebKit also needs `sudo npx playwright install-deps webkit` once, which on Ubuntu 20.04 installs `libflite1` and `gstreamer1.0-libav`), builds the dashboard (`apps/web`) and starts three processes: the API with the dashboard, the scan worker with the monitor scheduler, and Proov's website (`apps/marketing`). Each is started again 2 s after it stops on its own, so a scan that breaks the browser never leaves the dashboard or the scanner down; the interrupted scan is picked up again, and a scan that stops the worker twice ends failed with the reason (never charged) instead of stopping it a third time. A scan that runs longer than `SCAN_MAX_MINUTES` (default 120) — a page that never finishes loading, a script that never ends — is stopped: its browsers are closed and it ends failed with the reason, so it cannot hold a worker.

Working on the dashboard itself: `pnpm --filter @proov/web dev` serves it with hot reload on http://localhost:5173 (API calls go to the running API on 3001).

| What | Where |
|---|---|
| Dashboard | http://localhost:3001 |
| Proov's website (`apps/marketing`) | http://localhost:3003 |
| ProovBot page | http://localhost:3003/bot (the dashboard's `/bot` forwards there) |
| Test emails (sign-up and reset links, monitor alerts) | http://localhost:8025 (Mailpit) |
| Postgres | `localhost:5433`, user / password / db `proov` |
| S3 storage | `http://localhost:9102` (keys in `.env.example`) |

`LOCAL_DEV_TRUST_TARGETS=true` (the default in `.env.example`) treats every target as owner-verified so you can test click-through checks and see security details on your own sites. It is refused when `NODE_ENV=production`.

## Signing in

The first time, open the dashboard and **Create account**: the confirmation link lands in Mailpit (http://localhost:8025) — open it and you are signed in. The first account on an installation owns *Local workspace*, with every site and scan made before accounts existed; each later account gets its own organization and sees only its own. Five wrong passwords lock an address for 15 minutes; *Forgot your password?* sends a one-hour link (to Mailpit as well).

Plans: the sites and scans from before accounts (*Local workspace*) have no limits; a new account starts on **Free** (10 scans a month, 25 pages per scan, 1 monitor, no AI) — the line under your email shows the month's use and opens **Plan & usage** (usage, the plans side by side, *Upgrade*; payment opens with billing). Until billing exists, change a plan in Postgres: `update organizations set plan = 'pro' where name = '…';` (plans: `packages/core/src/plans.ts`).

**Team** (sidebar): invite by email with a role — the invitation lands in Mailpit too; the link lets a new address choose a password, or an existing account sign in and accept. Someone in several organizations picks one under their email.

For the CLI, CI and MCP: Integrations → **API keys** → name it → *Create key*, copy it (it is shown once) and set `PROOV_API_KEY`. *Revoke* stops it at once.

## Using it

- **Scan:** *New scan* is one box, like a chat: paste a URL; the pills under it open the size (This page / Quick / Standard / Deep), live site or staging, the extra browsers, the test logins, *Test a change* and *Advanced*; the eye previews the plan (every page, its kind and the minutes it takes) and the round arrow scans. The sites scanned last sit under the empty box, one click to fill it. While it runs you see the steps, every page moving from queued to done, and a live screenshot.
- **Results:** verdict with a one-line headline, score and grade, key numbers (bugs by severity, pages, since last scan, duration, browser, screens, last 5 scans). Tabs: **Summary** (why this verdict, fix first, needs review, what we need from you — each with its action), **Findings** (list + detail: assessment, why it might not be a bug, screenshots, a video and Playwright trace of the page for confirmed bugs, steps, the page's network and console, copy fix prompt / copy as issue, accept risk / won't fix / not a bug), **Pages** (screenshots, 11-screen matrix, speed, console & network), **Forms** (every form, each case, what was sent), **API** (every endpoint the pages called: answers, timing, fields), **Many users** (logins together, pages and endpoints alone vs together), **Go-live checklist**, **Coverage**.
- **What the score speaks for:** only what was tested. A check that never ran (no control pressed on an unverified site, no saved entry read back, no list to search, no time or video shown, no browser pass) is *not tested*, with the reason in the checklist, never *passed*; an area with nothing tested has no score; the line under the grade says from how many checks and pages it comes, and with fewer than half of the checks that apply run there is no score, and a to-do says how to let Proov test more. A site that refuses Proov (HTTP 401 or 403) or shows only a page asking for a password, with nothing else to test, ends as **Could not scan** with what to do (Sites → Access), never as *Not ready*. A site whose pages are drawn by scripts (almost no links until JavaScript runs) is crawled again in a browser.
- **Watching a scan:** the page shows the step it is on, how long since anything last happened, and each check after the page pass with its time. *Live* is shown only while the picture is fresh; otherwise it says *Latest picture* and how old it is. A browser that stops answering is closed after 5 minutes with nothing moving, the report says so, and the scan goes on; one that cannot open a page at all (Safari's engine on Ubuntu 20.04) is skipped within 30 seconds. **Stop scan** ends it early and keeps what it found: what did not finish is listed under *not covered*, and the verdict cannot be *Ready*. Near the scan's time limit, checks that have not begun are skipped, so its results are still saved. The *Deep* size also runs Safari and Firefox.
- **Testing behind a login:** Sites → **Logins** → *Add a test login* (kind of account, login page, username or email, password, how long to keep it — and, for two-step login with an authenticator app, the setup key or otpauth:// link; for sites that email a code or a sign-in link, tick *Sign-in codes or links come by email* and register the test account with the Proov address shown). Locally those emails land in Mailpit (http://localhost:8025), which is Proov's test inbox (`INBOX_URL`); a site under test must send its mail there. Saving tests it right away and shows a screenshot of what Proov sees once logged in. From then on every scan of that site also logs in as each saved account and tests the pages only it can see (the scan box shows *Also logged in as …*; untick it for a visitor-only scan). Only on verified sites (`LOCAL_DEV_TRUST_TARGETS=true` counts locally). Passwords are encrypted with `VAULT_KEY` — set your own in production; changing it means saved passwords must be entered again.
- **Getting into the app** (Claude key): once a test login works, Scout looks at the screen it reached and finds the way into the app itself (a workspace or branch to choose, a popup, a menu of buttons, rows that open by a click), then maps what is inside; those screens join the logged-in pages. On each screen it also opens what opens without leaving it — the account menu, notifications, a filter, a "new …" form (never sent) — keeps a picture of each and follows what is in them, two levels deep (*Coverage → Inside the app*). How far it maps grows with the scan's pages: 12 to 150 screens, 3 to 15 minutes. On a Staging / test scan, when the chooser offered other workspaces, organizations or branches, Proov then signs in again for each of them (up to 4, last of all the checks), goes in, maps it, and opens by their address the sections its menus did not reach: *Coverage → Every place* shows each section in each place — in its menus, only by its address, refused or sent elsewhere — and a section a place hides but still opens is listed under *Needs review*, as only the owner knows who should see it. A place counts only when Proov saw itself pick it by the words on the page (an app that skips the chooser and opens the last place used gives no such proof), and an address that may name another place — a record's id, a query, another host — is not tried in another place. On a live site, or with a pasted session (which cannot be signed in again, and whose switch would switch the browser it came from), only the first place is tested, and the report says so. It reads the screen's outline and the text of what looks clickable, gets in only by a click or a choice, presses nothing the journey guard refuses, stops every write in the browser while mapping, and presses each control in a fresh session. A screen still changing right after a press (buttons greyed out while the app loads, a spinner) is looked at again 2.5 s later, up to three times, before anything is judged by it. The way in is taken again after each new login, under the same write permission; a popup gone the second time is skipped, and a choice that is gone fails that login. What Scout chose is read from the page, not from the AI's words, and a workspace, organization or branch it chooses by itself gets no test data (forms, flows, the change's writes) until the login names it under *After signing in, choose*; Scout then chooses that one. Before any score, Proov checks that it tested the app and not only its front door: a login that could not get in, or found almost nothing behind it, gives no score and *Not ready* ("The app itself was tested" failed), with a to-do saying what to do. Pages at `#/` addresses are pages of their own, and a local or private address is not judged on https.
- **Forms:** every scan fills each form it finds case by case (empty, only required, spaces, wrong values, Arabic + emoji, complete entry) and stops everything the form sends inside the browser. Tick **Submit forms with test data** in the scan box to also send the correct entries and up to two wrong ones per form to the site (verified sites only, any environment): they create test records named "Proov Test", messages marked "[QA TEST — please ignore]" — the Forms tab lists them, and **Delete test records** removes the ones whose address the site gave (after checking each is Proov's); the rest are listed with what to look for. Login, payment, sign-up / password and CAPTCHA forms are never sent.
- **Several users saving at once** (checkbox; Staging / test scans with *Submit forms with test data*): each saved form gets the same entry again, a new entry from 5 sessions at the same moment, and a double click — the Forms tab shows every answer. **Check rate limits** (checkbox; verified sites; your tick is the authorization): 15 wrong logins with a made-up account and 6 reset requests for Proov's test address — the Forms tab shows what limited them, or that nothing did.
- **Many users at once:** pick 5 or 10 under the scan box's *Advanced* (25 on staging). Verified sites only; uses the saved test logins plus visitors; reads only, capped, and it stops as soon as the site starts failing or refusing. Results in the *Many users* tab.
- **Flows:** Sites → *Flows* → *Start recording* (as a visitor or logged in as a saved test account). Click on the picture of the page to click in it, type into the field you clicked, press Enter / Tab / Esc, pick dropdown options, *Add check* for a text that must show, *Undo last*, then name and save. Every scan replays every flow; *Run now* replays one at once (writing nothing).
- **Monitors:** *Monitor* on a scan (or Monitors → *New monitor*) re-scans on a schedule and alerts only when something changes — by email, Slack (incoming-webhook URL) or Microsoft Teams (in the channel: ••• → *Workflows* → *Send webhook alerts to a channel*, then paste the copied link). The send button (*Send a test alert*) checks each one.
- **API description:** on verified sites, a scan also looks for the site's OpenAPI / Swagger description, JSON or YAML (`/openapi.json`, `/swagger.json`, `/v3/api-docs`, `/openapi.yaml` …) and calls each documented read it can fill from the description's examples once, without a login — the API tab shows what was called and what was not.
- **Badge:** Sites → *Badge* copies a Markdown badge (`/api/projects/<id>/badge.svg`) showing the latest verdict and grade — for a README or a footer.
- **Protected sites:** Sites → **Access**. *Firewall bypass header*: create it and paste the shown expression into a Cloudflare WAF custom rule with action *Skip* (other firewalls: allow requests whose `x-proov-bypass` header has the value). *Staging password*: for sites behind a browser username/password prompt. Sites that sign in only with **Google / Microsoft**: Logins → *Google / Microsoft sign-in* → paste the test account's session (Cookie-Editor JSON or the Cookie header) and a page only that account can open.
- **Reports ▾ / Export ▾ / Share / Monitor / Run again** on every scan. *Export ▾ → Playwright tests (.zip)* gives the developers a test project for their repo: every tested page as a smoke test and a regression test per open bug (fails until fixed); `BASE_URL=… npx playwright test` points it at a local or staging copy. **Ctrl/⌘+K** jumps anywhere. **Issues** lists open bugs across all sites.

## Testing a change

One engine, four ways in. Proov reads the ticket from the site's connected tracker (with the acceptance criteria Jira keeps in custom fields), plans checks for what the change should now do — the pages it touches first — works each one out step by step on the live page, then replays it fresh for the verdict (twice before calling it broken). Each check ends **works**, **does not work** (a bug) or **not verified** (Proov could not take a step — never counted against the change), with the reason. Needs `ANTHROPIC_API_KEY`; clicking through a site needs its owner verified (`LOCAL_DEV_TRUST_TARGETS=true` counts locally); forms are sent only on a test site or with *Submit forms with test data*.

- **Dashboard:** scan box → *Test a change* → what changed, and/or the ticket (`WEB-123`, `#45` or its link). The result is the *Change* panel on the scan.
- **CI:** `pnpm proov ci https://pr-12.example.vercel.app --change` sends git's diff against `--base` (default: the pull request's target branch), the pull request and the ticket it names; `--change-summary "…"` and `--ticket WEB-123` say it in your words. The pull-request comment gets a *Change tested* section.
- **From the ticket:** Sites → *Issue tracker* (connect it first) → *Test tickets automatically*: the label (GitHub, GitLab) or the status or label (Jira, Linear) that means "ready to test", the address to test (a staging site; default the site itself), whether it is a test site, and *Post the result on the ticket*. Saving shows the webhook address **once** — add it in the tracker:
  - GitHub: repository → Settings → Webhooks → Add webhook; Payload URL = the address, Content type `application/json`, events: Issues only.
  - GitLab: project → Settings → Webhooks; URL = the address, Issues events only.
  - Jira: ⚙ → System → WebHooks → Create a WebHook; URL = the address, Issue created and updated (a Jira admin).
  - Linear: Settings → API → Webhooks → New webhook; URL = the address, Issues.

  When a ticket of the connected repository, project or team gets there, Proov tests it and comments on it: first what to do (don't merge yet, a person should look, or OK to merge as far as Proov tested), then what failed with the request to reproduce a failed API call (checks that say the same thing about one route share a line), what else it found, what works, what could not be proved, and a link to the report. On GitHub and GitLab a new result replaces Proov's last comment, so a ticket shows one result; Jira and Linear get a new comment each time. A ticket is not tested again while its test waits or runs, nor within 10 minutes; each test counts as a scan of the plan. The address is the webhook's password: *New webhook address* replaces a lost one and stops the old. The tracker must reach Proov at `PUBLIC_BASE_URL` — a public address once hosted; locally, a tunnel.
- **Coding agents (MCP):** `test_change`, then `wait_for_scan` (below).

### What a change test checks beyond its pages

- **The API the change touches.** The AI writes API calls from the diff, the ticket and the endpoints seen. Each call is made as written, then with bad input (a malformed id, an empty body, broken JSON, wrong types, a value far too long) and, when signed in, with no login. A server error on bad input, twice, is a bug. A 401, 404 or redirect may be Proov's own mistake, so it is *not verified*, never a bug. Evidence is a `curl` line.
- **The endpoints no plan chose.** Every GET the pages called, the changed code declares or the API's own description lists is called too, and shown as one result. A route with an id gets a malformed one, never a guess that could be someone's record.
- **Writes and deletes.** POST, PUT and PATCH run only on a test site. DELETE never runs, nor does a write to an address that pays, orders or makes an account (`/orders`, `/place-order`, `/checkout`, a POST to `/users`), whatever a plan says and however the address is written (`/api/%6Frders`, `/api/orders.json`). It is judged by the address, so a write under another name is not stopped. A GraphQL API at such an address is not asked what it can read either, as that question is a POST.
- **A backend with no pages.** When the address answers JSON, or shows no page at all while a usual API address answers (`/graphql`, `/health`, `/openapi.json`…), Proov tests the API alone and says so. Save a token in Sites → Access → *API token*: it is sent as a bearer token with API checks only, and compared with an answer with no token. With no token and no page, the *Key pages load* row stays *not testable*: a backend needs no home page, but a website with only its API answering is down, so such a scan is never plain *ready*. A broken home on a site with any other page is a broken home, whatever its API answers.
- **A GraphQL API.** One POST address, and its errors can answer 200, so the answer decides: an error in it is a failure, unless it says Proov needs a login or wrote the query wrongly (*not verified*). What the API lists about itself goes to the planner, so it names real operations, and each read that needs no value is called plainly, as a change often breaks the call nobody thought to write. GraphQL's own parser reads each document. A query only reads, so it runs on any verified site; anything else in the call that could run (a document in the address, a stored operation) makes it a write. A mutation runs only on a test site and only when its name is an ordinary edit (`addInvoice`, `updateTask`), and one that deletes, pays, orders, logs out or makes an account is never sent, nor a query named as one or as a write (`placeOrder`). An API that turned its list off gets only the planned calls, and a note says so.
- **What else uses the changed code** (`proov ci --change` only, as it needs the repository). Git finds the functions a diff touches, the code that uses them and the routes in those files, and the plan is told: a small diff in widely used code is not a small change. A ticket or a pull request tested from its webhook has its diff, not this.
- **Sign-in.** When a change touches sign-in (by a file, by what its code is used by, or by what it says), each test account gets a fixed set with no help from the AI: its pages are closed to a visitor, an ended session closes them, a wrong password is refused, logging out works. A wrong password and a logout need a test site or *Submit forms with test data*; a password account signs in again for them, so the scan's own session stays. One account opening pages only another reached runs on a test site only, and a person decides.
- **What a test can prove.** Text, an address, the order of texts (a sort), and that the page changed after an action (a filter or a toggle whose result is not known in advance).
- **Two looks at every result.** A separate AI call reviews each pass (steps that reached the result another way, or a pass no review could look at, are *not verified*) and each failure, on the stronger model and with the code the change touched, as it decides what a person is told is a bug: a test that looked for "Sign out" where the page says "Log out", stopped at a sign-in form, or looked for the site's or an account's name nothing promised is not a bug. A field an API check did not find gets the same review, with the answer's structure and never its values; the same field under another path is the check guessing, and not a bug, and it passes only if the review of its answer agrees. An API call that passed is read once more by the small model, against what it promised: a status cannot say whose data came back. That review does see the answer's values, up to 3,000 characters: JSON with fields named as secrets or credentials emptied in code (a string holding JSON too), or, for a GET that answers an HTML page, the text a person sees on it, read in the browser. Both then pass the AI gateway's filter, so a field under another name with a value of no known shape can still reach the model. A call that passed with no such look is *not verified*, and any other answer is not read, so only a promise about its status can pass.
- **A test too weak to count gets one more try, told why.** A label alone (`Phone:`) is never a proof. A field that must survive a save is read by Proov itself and looked for afterwards, so it works for a number or an address the model is not shown. A page plainly broken for a check (it shows `undefined`, or an error) is a failure once the stronger model agrees.
- **A pass another test contradicts does not stand.** When a form test or the amounts check finds a page's data wrong, a pass on that same route says *not verified*: it may have looked at one good record. The same goes for a pass on an API endpoint (its method, address and, on GraphQL, its field) that gave another test account someone else's data, as it may only mean this account asked first.
- **Bad input is its own line.** An endpoint that crashes on bad input fails one line of its own with the request to reproduce it, and the checks that reached it keep their own results. A check that promised a refusal and got an answer is S1, and leads what failed.
- **The comment says the rest.** A ticket's or pull request's comment also lists, worst first, what the scan found that the last scan did not have, and marks what a person must judge. With no last scan to compare with, it says nothing of it, as everything would look new.
- **Test pull requests automatically** (GitHub). Sites → Issue tracker → *Test tickets automatically* → *Also test each pull request when it opens and when it gets new commits*, with the address to test. In GitHub's webhook tick Issues and Pull requests. Proov reads the description and changed files, tests that address and comments on the pull request. Drafts wait, a pull request from a fork is never tested (its code and text are a stranger's), and one commit is tested once. GitLab merge requests are not built.

### On every scan

- **One item, two amounts.** Each amount is tied to the link in its row or card, and compared with the item's own page and other lists, per account. A difference is looked at again in a fresh browser before it is reported, and goes to *Needs review* without the AI.
- **A value the page lost.** `undefined`, `NaN`, `[object Object]` or `{{ name }}` where a value belongs is a bug, read from the rendered page.
- **A field that does not save.** When an edit form shows a saved entry back, every field typed must be in it.
- **A filter or toggle that does nothing.** On a verified site's fully tested pages, each named checkbox, radio button and list outside a form is used, up to eight a page, from the page as it opened. When the page's text and markup come out the same and nothing was sent, it goes to *Needs review*, with no AI involved. Nothing it would write is sent, on any site, as trying to write already says it does something; only a site that writes on a plain GET or through a WebSocket is not stopped. The guard that keeps Proov from deleting also sees the option a list would choose. A page that only draws itself again the same counts as nothing; a box in a table's row is not a filter.
- **A visitor being refused.** A visitor's page asking its own API whether it is signed in gets a 401 by design, so that is not a bug. The same 401 to a signed-in page is.
- **A form that takes only a local phone number.** Proov enters reserved fictional numbers, and never makes up a local one, which could be a real person's: no reserved range is known for Saudi numbers. Save a number of your own in Sites → Access → *Test phone number*: it is sealed, tried first, kept out of AI prompts, gone from everything a form test reports however a page wrote it, and covered in the form's own screenshots. A page that shows it back as text can still appear in a screenshot, and a form may send it a message.

## The lab

Real test projects with real open pull requests: a backend-only API, an API with a frontend, a shop, a small CRM, a reverse proxy, a GraphQL backend whose errors answer 200 and whose home address has nothing on it, a single-page app with client-side routes, and an Arabic right-to-left booking site, in private `laith-abinajem/proov-lab-*` repositories. Each has one pull request with planted bugs and one clean one; what is planted is written only in [bugzoo/lab/expected.json](bugzoo/lab/expected.json), never in the pull request. `scripts/lab/run.mts` starts each app, tests each open pull request as CI would, with the real AI, comments on it, and scores what it caught and every false alarm. It costs about $0.05 per project.

```bash
set -a; . ./.env; set +a
cd apps/api && ../../node_modules/.bin/tsx ../../scripts/lab/run.mts --repo proov-lab-shop --fresh
```

A finished run is not repeated without `--fresh`, and results are in `~/proov-lab/results`. [bugzoo/p5-invoices](bugzoo/p5-invoices/expected.json) is the same idea inside the end-to-end tests, with each bug switchable.

## CLI

```bash
# One-off scan straight into the database, reports written to apps/worker/out/
pnpm scan https://example.com --pages 40 --full 8

# CI gate against a running API (needs PROOV_API_KEY; exit 0 pass · 1 gate failed · 2 scan failed · 3 timed out)
pnpm proov ci https://staging.example.com --preset standard --fail-on S2 --junit proov.xml --json proov.json
pnpm proov preview https://example.com          # plan only, no scan

# A pull-request preview: compare with production's latest scan, fail only on new bugs, write a PR comment
pnpm proov ci https://pr-12.example.vercel.app --baseline https://example.com --new-only --fail-on S2 --summary proov.md
```

Bugs are matched across hosts by rule and problem (the host part of addresses is ignored), so the preview's findings line up with production's. Integrations → *CI* has a ready GitHub workflow that runs on every preview deployment, and a GitLab CI job for merge requests (the bugs in the merge request's test report, one Proov comment on it), and keeps one Proov comment on the pull request — found by a hidden mark, so no other tool's comment is ever edited; a deployment without an open pull request (production) ends quietly. It runs once Proov is hosted and its CLI is published.

`--api` (or `PROOV_API_URL`) points the CLI at another Proov API; `PROOV_API_KEY` signs it in (Integrations → API keys) — the workflow reads it from the repository secret of the same name.

## MCP server (coding agents)

```bash
# Claude Code (any other MCP client: same command, stdio transport)
claude mcp add proov -e PROOV_API_URL=http://localhost:3001 -e PROOV_API_KEY=proov_… -- /home/laith/ai-qa/node_modules/.bin/tsx /home/laith/ai-qa/apps/mcp/src/bin.ts
```

Start it directly as above — not through `pnpm run`, which prints a banner on stdout (the protocol channel).

**Remote (for AI app builders and cloud agents):** the API answers MCP itself at `POST /api/mcp` (Streamable HTTP, JSON answers, no event stream), signed in with an API key — `Authorization: Bearer proov_…`, never a browser session. Add it as a custom MCP server in Lovable (Settings → Connectors → Custom), Replit Agent (Integrations → MCP) or v0 (MCP Connections); each tool call runs through the API's own routes with that key. They reach it once Proov is at a public address. One call waits for a scan at most 4 minutes; call `wait_for_scan` again to keep waiting.

Tools: `start_scan`, `test_change`, `wait_for_scan`, `get_scan`, `list_findings`, `get_fix_prompt`, `preview_plan`, `list_scans`, `list_monitors`, `create_monitor`, `pause_monitor`, `run_monitor`, `list_flows`, `run_flow`, `get_evidence`. Typical loop: start a scan of your staging site → wait → fetch the fix prompt of each bug → fix → scan again. After a fix, `test_change` (the site's address, what the change should do and/or its ticket, the changed files with their patches) → `wait_for_scan` says which checks of the change work.

## Worker

`pnpm dev` runs the worker as its own process. To run it by hand instead: `EMBEDDED_WORKER=false` for the API, and `pnpm worker` in another terminal (queue worker + monitor scheduler); `EMBEDDED_WORKER=true` keeps everything in the API process (one crash then stops both). Several workers can run at once: jobs and monitor runs are claimed with `FOR UPDATE SKIP LOCKED`, and running jobs send a heartbeat so they are not reclaimed.

## Quality gate (what CI runs)

```bash
pnpm -r typecheck
pnpm -r test         # needs Postgres running (DB tests use separate proov_test and proov_api_test databases) and the browsers;
                     # the pipeline's files run one at a time (real scans inside) — about 4–6 minutes
pnpm boundaries
```

The pipeline tests include an end-to-end run of the bug zoo over HTTP: every planted bug must be caught and every clean trap must stay silent.

## AI

`ANTHROPIC_API_KEY` in `.env` turns on the AI steps (`packages/ai-gateway`: Claude Haiku 5.5 for the many small calls, Sonnet 5.5 for the few that need judgement; each scan stops its AI at $0.50, and it draws on the plan's monthly AI allowance — Free has none). Without it, Proov runs every deterministic check and says what the AI would have done.

- **Verify and triage:** a reported bug is checked again by the stronger model — a confident "not a bug" moves to *Needs review*, never deleted; clearly not-user-facing review items become observations. Code still decides the verdict.
- **Learning:** each confirmed bug becomes one anonymous, general lesson (no company, site, person or address — a lesson that names one is dropped). The library dedupes and grades new lessons itself; only the unsure ones wait for a founder (*Learning → Needs you*). The Learning page and the lessons are for founders only (the addresses in `FOUNDER_EMAILS`); a customer sees a lesson only where their report lists the ones that fit their site as recommended checks.
- **Main journeys:** on verified sites, every scan (except *This page* and a change test) walks the site's main journeys like a customer, step by step from each page's accessibility outline: a shop's **money tour** (a product → the cart → the checkout, stopping before payment), the app behind the first test login, and up to three journeys in all, chosen for the site. Each is replayed fresh for the verdict; one that fails twice is a bug and fails *Critical flows complete*, and a pass is looked at once more by a separate AI call — steps that reached the result another way (a search that found nothing, then the product opened from the home page) are *not verified*, never *works*. Proov never pays, orders, books or creates an account: the button (or the form Enter would send) is judged on the page itself, whatever the AI called it, and never pressed; a form holding such a button is left untouched. It walks past a cart only with *Submit forms with test data* or on a test site. The scan box's *Walk the main journeys* turns it off.
- **Testing a change:** below.
