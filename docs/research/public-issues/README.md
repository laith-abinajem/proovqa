# Public bug trackers: what real sites and apps break on

> Rule of thumb: about 2,000 public bug reports, sorted by what the user saw and whether Proov would have caught it — the first "missed set" of the [experience library](../../02-architecture.md#experience-library-learning-loop), and the reason for three checks built on 2026-10-31.

Status: draft · 2026-10-31

## Contents

- [Sources](#sources)
- [Method](#method)
- [Round 1: websites and shops](#round-1-websites-and-shops)
- [Round 2: CRMs, restaurants, clinics, dashboards](#round-2-crms-restaurants-clinics-dashboards)
- [Checks built from it](#checks-built-from-it)
- [Next candidates](#next-candidates)
- [Files](#files)

## Sources

All public GitHub issue trackers, read through the GitHub search and issues API on 2026-10-31.

| Round | Source | Issues |
|---|---|---|
| 1 | [webcompat/web-bugs](https://github.com/webcompat/web-bugs) — real site breakages reported by visitors (≈237,000 in total), by symptom label (`trend-login`, `trend-layout`, …) and cause label (`type-payment`, `type-recaptcha`, …) | 559 |
| 1 | [WooCommerce](https://github.com/woocommerce/woocommerce) cart and checkout bugs | 100 |
| 1 | [Shopify Dawn](https://github.com/Shopify/dawn) theme bugs and accessibility issues | 100 |
| 2 | CRMs: EspoCRM, SuiteCRM, Twenty, Krayin, Frappe CRM, Monica, Odoo | 340 |
| 2 | Restaurants: TastyIgniter, OpenSourcePOS, and webcompat reports of restaurant and food-ordering sites | 176 |
| 2 | Clinics and booking: OpenEMR, HospitalRun, Easy!Appointments, cal.com, Marley, and webcompat reports of clinic, hospital and pharmacy sites | 296 |
| 2 | Dashboards and internal tools: Metabase, Superset, Appsmith, Directus, react-admin, Refine, NocoDB, and webcompat reports of CRM / admin sites | 449 |

Round 2 leaves out every issue already in round 1. Duplicates by address are dropped.

## Method

Each report (title, labels, the first 900 characters of its body with markup and code blocks removed) was read by an AI agent with a fixed brief ([round 2 brief](data/apps-BRIEF.md)) and given: a symptom group, one plain sentence of what the user saw, whether it broke in one browser only, **would Proov's checks of that day catch it** (yes / partly / no, with the rule), whether **any automated outside tester** (with a login, for apps) could detect it without knowing the business rules, and if so a generic check that would. Spam, chores and feature requests are left out of the counts.

Hypothesis: the yes / partly / no judgements are an AI reading of a report, not a scan of the site. They rank where to build; they are not a measured catch rate. A measured rate needs the bug zoo or real sites.

## Round 1: websites and shops

683 real bugs. Proov would catch **79 (12%)**, partly 200, not 404. 469 are detectable from outside; 424 broke in one browser only (webcompat reports come mostly from Firefox users).

| Group | Bugs | Caught | Partly | Not |
|---|---|---|---|---|
| Layout broken | 99 | 6 | 25 | 68 |
| Download / clipboard / fullscreen | 74 | 0 | 6 | 68 |
| Cart, checkout, payment | 65 | 2 | 24 | 39 |
| Something not visible | 52 | 5 | 23 | 24 |
| Click does nothing | 51 | 5 | 30 | 16 |
| Page will not load | 44 | 11 | 28 | 5 |
| Video and media | 40 | 0 | 2 | 38 |
| SSL and security | 39 | 27 | 12 | 0 |
| Cannot scroll | 33 | 0 | 1 | 32 |

Most asked-for checks: the page looks different in Firefox / Safari (34), the page will not scroll or jumps back (33), media will not play (27), a click works in Chromium only (22).

## Round 2: CRMs, restaurants, clinics, dashboards

1,084 real bugs. Proov would catch **164 (15%)**, partly 310, not 610. 705 are detectable by a tester with a login.

| Kind | Bugs | Caught | Partly | Not |
|---|---|---|---|---|
| CRM | 301 | 44 (14%) | 66 | 191 |
| Restaurant | 164 | 38 (23%) | 54 | 72 |
| Clinic / booking | 238 | 43 (18%) | 76 | 119 |
| Dashboard | 381 | 39 (10%) | 114 | 228 |

| Group | Bugs | Caught | Partly | Not |
|---|---|---|---|---|
| Page will not load | 134 | 62 | 58 | 14 |
| Save / edit data | 109 | 10 | 26 | 73 |
| Form input | 96 | 11 | 33 | 52 |
| Layout broken | 85 | 5 | 17 | 63 |
| List, table, search, filter | 81 | 7 | 15 | 59 |
| Calendar, booking, time | 56 | 3 | 21 | 32 |
| Reports and charts | 40 | 1 | 2 | 37 |
| Notifications, email, SMS | 38 | 1 | 2 | 35 |

Most asked-for checks (detectable bugs missed today): search / filter / sort / paging gives wrong rows (74), an error message after an action (65), a save that does not stick or comes back changed (54), reaching deeper screens (36), a spinner that never ends or a blank page (20), times and dates entered vs shown (20), overlapping or cut-off text (20).

## Checks built from it

Built 2026-10-31 — the three largest gaps of round 2 that need no AI:

| Rule | What it does | Code |
|---|---|---|
| `ui-error-after-click` | While clicking controls: a new failure message on the page ("Something went wrong", a red toast; English and Arabic wording) or an HTTP 5xx from the site's own server is a finding, confirmed on a fresh load. An error after a write Proov blocked is Proov's doing and never reported. | `packages/browser/src/exercise.ts` |
| `list-search-misses-row`, `list-search-does-nothing` | A page with a search box over a list (table, list, cards) is searched for a word from one of its own rows: the row must still show; rows that all stay as they were mean the search does nothing. Typing, Enter and the search button only; confirmed on a fresh load. | `packages/browser/src/list-search.ts` |
| `form-saved-text-changed`, `form-saved-not-found` | With "Submit forms with test data", one entry Proov saved per form (the Arabic, emoji and quotes one, or the complete entry) is read back at the address the save named and on the form's page, found by their unique tag: text that came back changed (escaped twice, "?" for Arabic, emoji lost) or an entry missing at its own address is a finding. | `packages/pipeline/src/read-back.ts` |

Built the same day, the next three:

| Rule | What it does | Code |
|---|---|---|
| `layout-text-overlap` | Text drawn over other text, at one screen size per device group (phone, tablet, desktop). | `packages/browser/src/overlap.ts` |
| `ui-stuck-loading` | A spinner, skeleton, busy region or "Loading…" still showing 15 s after the page started loading and 8 s later, on two loads. | `packages/browser/src/stuck-loading.ts` |
| `ui-page-wont-scroll`, `ui-scroll-jumps-back` | A tall page the mouse wheel and the End key do not move, or that snaps back to the top. | `packages/browser/src/scrolling.ts` |

And `ui-back-button-trapped` (`packages/browser/src/back-button.ts`): Back on a freshly opened page must leave it. And `engine-controls-missing` (`packages/pipeline/src/engine-gaps.ts`, `packages/browser/src/controls.ts`): the buttons, links and fields Chrome shows on a key page compared, by label, with Safari's engine and Firefox at the same size — for review.

## Next candidates

From both rounds, generic and AI-free: the same page compared across engines by screenshot; media that will not play (Playwright's Chromium has no H.264, so a check would need care); a time entered vs shown back (time zones); special characters in search; clipped text.

## Files

| File | What it holds |
|---|---|
| [data/issues.jsonl](data/issues.jsonl) | Round 1 issues as read (address, title, labels, trimmed body) |
| [data/classified.jsonl](data/classified.jsonl) | Round 1 verdicts, one per issue |
| [data/apps-issues.jsonl](data/apps-issues.jsonl) | Round 2 issues as read |
| [data/apps-classified.json](data/apps-classified.json) | Round 2 verdicts |
| [data/apps-BRIEF.md](data/apps-BRIEF.md) | The brief the round 2 agents followed |
| `data/build*.py`, `data/sum*.py` | Build the trimmed issue files from the API answers; count the verdicts (`python3 -I data/sum2.py <dir>`) |
