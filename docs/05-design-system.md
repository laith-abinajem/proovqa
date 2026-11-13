# 05 — Design system (our own product)

Status: draft · 2026-10-29

How **our** app, reports and marketing site look and stay in sync. (How we test customers' design is in [03 § Design and UI rules](03-rulebook.md#13-design-and-ui-rules).)

## Contents

- [Direction](#direction)
- [Tokens: one source, every surface](#tokens-one-source-every-surface)
- [Arabic and RTL first](#arabic-and-rtl-first)
- [Surfaces and priorities](#surfaces-and-priorities)
- [The app today (apps/web)](#the-app-today-appsweb)
- [Rules enforced in code](#rules-enforced-in-code)

## Direction

| Surface | Reference | What we take |
|---|---|---|
| App (dashboard, findings, settings) | linear.app | Dense but calm lists, fast keyboard navigation, subtle borders over heavy shadows, strong dark mode, restrained accent color, command palette |
| Report (HTML/PDF) | Linear issue view + editorial print layouts | Clear severity hierarchy, scannable cards, evidence side by side, prints cleanly |
| Marketing site | framer.com | Bold typography, generous space, motion that explains (scan → findings → verdict), live sample report |

We take **principles**, not their brand: no copied logos, colors, layouts or assets.

Our own site and app must pass our own scanner with a "Ready" verdict — it is our best demo.

## Tokens: one source, every surface

```
packages/tokens/src/*.json          ← the only place values live
        │  build (Style Dictionary or a small script)
        ├─▶ CSS variables (:root, [data-theme="dark"], [dir="rtl"])
        ├─▶ Tailwind theme (maps utilities to the variables)
        ├─▶ TypeScript constants (charts, canvas, PDF)
        └─▶ Brand overrides (white-label: one JSON per agency)
```

Three layers:

| Layer | Example | Used by |
|---|---|---|
| **Primitive** | `gray.900`, `blue.500`, `space.4`, `radius.md`, `font.size.14` | Only by semantic tokens |
| **Semantic** | `surface.base`, `surface.raised`, `text.primary`, `text.muted`, `border.subtle`, `accent`, `focus.ring` | Components |
| **Domain** | `severity.s1`…`s4`, `verdict.ready` / `risks` / `not-ready`, `status.fixed` / `open` / `regressed` | Report + findings UI |

- Change a primitive or semantic token → app, report, PDF and charts all change together.
- Light and dark themes are two sets of semantic values; components never know which theme is active.
- **White-label:** an agency's brand is a small override file (accent, logo, font) — no code change.

## Both directions, equally polished

English (LTR) and Arabic (RTL) are both first-class; neither is a mirrored afterthought. The app, reports and marketing site ship in English and Arabic from launch.

- Layout uses logical CSS only: `margin-inline-start`, `padding-inline-end`, `inset-inline-start`, `text-align: start`. No `left`/`right` in component styles.
- Direction-aware icons (arrows, chevrons) flip via a token/utility; icons that must not flip (play, logos, checkmarks) are marked.
- Fonts *(to choose and test)*: an Arabic family with a matching Latin face, e.g. IBM Plex Sans Arabic + IBM Plex Sans, or Noto Kufi/Naskh Arabic + Inter. Check Arabic line-height and diacritics in the type scale.
- Numbers, phone numbers, URLs and code in Arabic UI are isolated (`<bdi>` / `dir="ltr"` spans) by shared components, not by hand.
- Every screen is reviewed in Arabic and English, light and dark.

## Surfaces and priorities

1. **Report** (Phase 1) — the product customers see, share and pay for. Designed first.
2. **Marketing site** (Phase 1) — built in Framer if its Arabic/RTL support is good enough (to verify), otherwise in code with the same tokens.
3. **App** (Phase 2+) — minimal at first: projects, scans, findings, brief confirmation, re-test.

## The app today (apps/web)

Built 2026-10-29 (React + Vite + TypeScript, served by the API at `/`). Black theme; layout and screen structure informed by the [QA.tech UX brief](research/competitors/qa-tech-ux.md) (labelled sidebar, verdict-first scan report, list + detail split, evidence dock, live run canvas), with Linear-style density.

- **Colours:** every colour is a token (`packages/tokens/src/tokens.json` → CSS variables at start-up). Added for the app: `highlight` (the one lime accent: active nav marker, eyebrow dots, focus glow), `hairline` (row separators), `info` (live/running), and `grade.a–f` for letter grades. Status colours (verdict, severity, grade) are used only for status.
- **Type:** Inter for UI, IBM Plex Mono for eyebrow labels, URLs, logs and code, IBM Plex Sans Arabic for Arabic.
- **Structure:** hairline-separated cell grids instead of floating cards; 12px radius on panels; 36–44px rows; monospace uppercase eyebrows.
- **Screens:** Overview (a bar into New scan, at-a-glance numbers, ideas, recent scans, sites) · New scan (alone on its page and centred, like a chat: one question, the address box with option pills — size, environment, browsers, logins, change test, advanced — that open small panels, the eye for the plan preview, a round send button, recent sites under the empty box, the safety line) · Scans · Scan (live run canvas → result: verdict + headline + score ring, key-numbers strip with last-5 history squares, tabs Summary / Findings (split list + detail) / Pages (screenshots, 11-screen matrix, console & network) / Forms (summary cells with a *Delete test records* button in the created-records callout, one expandable panel per form: fields with required marks, a case table — case, entered, should be, result, what happened, sent badge — and the page after the correct entry) / API (summary cells, endpoint table — method, path template, calls, answers, median, p95 — rows open to the example address, calling pages and answer fields) / Many users (summary cells, logins-at-once table, page-or-endpoint table: alone vs together — median, slowest 5 %, worked, error badges) / Go-live checklist / Coverage (facts, not-covered list and a site map: pages as a tree by address, coloured by result, full / light / logged-in, finding counts; a page opens its drawer)) · Issues (all sites) · Sites (grades, verification, **Flows** — saved flows with their last replay and a recorder: the page as a picture to click on, a typing box, keys, checks, steps, save — test logins: add / test with an after-login screenshot / edit / delete) · Monitors · Learning (founders only) · Integrations (CLI, CI, MCP, ProovBot).
- **Components:** VerdictBadge, Grade, ScoreRing, SeverityTag, SeverityBar, HistorySquares, KPI strip, Stat, assessment card (two-tone: verified bug vs needs review) with the amber "why this might not be a bug", EvidenceDock (Network / Console, "only errors", copy as cURL, Proov's own safe-mode blocks labelled as such), TodoCards (each gap with its action), LoginsDialog, ScanBox (with the *also logged in as* toggle), Drawer, Modal, Menu, Toast, CommandPalette (Ctrl/⌘+K), Empty, Skeleton.
- **Motion:** 150–300 ms fades and slides, pulsing live dot; all of it off under `prefers-reduced-motion`.
- **Since the last scan:** each page's phone and desktop screenshots are compared with the site's previous scan — the page view shows Before / Now / What changed (changed pixels in red), the page card a *changed N%* badge (amber from 10%), the Summary a *Looks different since the last scan* panel (pages at 5% or more).
- **Arabic UI — built 2026-10-30.** A switch in the side bar (العربية / English, remembered per browser) turns the whole app right to left: `<html lang="ar" dir="rtl">`, IBM Plex Sans Arabic, Latin digits. Texts live beside the code as pairs — `tr('Scans', 'الفحوصات')` (`apps/web/src/i18n.tsx`) — and switching re-renders everything, so label maps are getters or functions. Rules: text that comes from the server (finding titles, details, notes) gets `dir="auto"` so English keeps its own punctuation order; displayed addresses are wrapped in Unicode isolates (`shortUrl`), code and inputs for URLs, emails and keys are `dir="ltr"`; arrows that mean forward/back carry `flip-rtl`; small labels lose their spaced monospace look in Arabic (letter-spacing breaks Arabic joining). Finding titles and fix hints come in Arabic too (`packages/report/src/finding-ar.ts`: every Proov rule and all 104 axe rules, matched by rule and title shape — an unexpected title shape falls back to English rather than to a wrong Arabic text; `fixHintArFor` in `packages/pipeline/src/fix-hints.ts`), in the dashboard and the Arabic reports. Finding details ("What Proov saw") come in Arabic too (`packages/report/src/detail-ar.ts`, added 2026-10-30: every detail Proov writes, matched by rule and detail shape; measured values, addresses, field names, versions and the site's own words carry over unchanged; a shape it does not know falls back to the English, labelled as English — `packages/pipeline/src/detail-ar.test.ts` runs the real checks through it so a reworded detail fails a test), and so do Proov's step lines (`stepLine`) and each form case's name and result in the Forms tab (`arabicCaseName` / `arabicCaseDetail`, added beside the English when the API serves a scan). In Arabic titles, details and fix hints, every run that holds Latin letters or digits is wrapped in a Unicode first-strong isolate (`isolateRuns` / `arText` in `apps/web/src/format.ts`), so code, addresses and quoted text keep their order inside the right-to-left sentence ("parseFloat()", not "()parseFloat").

- **Polish pass — 2026-11-01** (founder: "enhance the design … more professional"). Quiet text is readable: `textMuted` / `textFaint` raised to #a1a1aa / #7c7c85 (dark) and #52525b / #71717a (light), so both reach 4.5:1 on every surface — `packages/tokens/src/tokens.test.ts` fails a token change that drops below it. Scan header: the site kind in words (Small site, Content site, Online shop, Web app — never P1–P4), one meta line (when, browser, screens, languages), the score in its own tile, the actions as one toolbar with *Missed a bug?* at its end; the key-numbers strip is seven fixed columns (four, then two, on narrower screens), so no value clips. The side bar ends with one status line (tags for *AI off* and *dev* only when they apply), an account card (initial, email, plan, this month's scans as a thin bar) and a row of small buttons (language, ProovBot, sign out). The scan box keeps size, browsers and environment in its row; the four opt-in tests sit under *Advanced tests*, each with its name and one line on what it does (a count shows how many are on). A site card has two actions (*Latest results*, *Scan again*) and one *Settings* menu (test logins, flows, access, issue tracker, README badge); *not verified — verify* is the tag and the button. Long files on Integrations show their first lines with *Show all N lines* (copy always copies the whole). Page cards are named by their path when the site gives many pages the same title. Small numbers in a panel use `mini-stats` cells, never a sentence of mixed bold runs.
- **Chat-style scan page — 2026-11-13** (founder: the scan page alone, like ChatGPT, with buttons that open; dark, ideas from Vercel, Framer, Linear, Next.js and Resend). Taken from them: near-black surfaces with hairline borders, one light primary button, 34 / 28 px buttons with 8 / 7 px corners, pill options that open a panel (`components/Popover.tsx`, opening upward when the screen has more room above), large tight headings (−0.035em). The lime highlight stays the only accent. On a scan, *Run again* is the one light button, the grade sits beside *Score* instead of stretching under it, and a menu opens toward the side of the screen with room.

## Rules enforced in code

| Rule | Check |
|---|---|
| No raw colors, sizes, radii or shadows in components | Lint rule (stylelint / eslint) on `packages/ui` and `apps/web` |
| No physical direction properties (`left`, `margin-left`…) | Lint rule |
| Tokens build is the only source of CSS variables | CI fails if generated files are edited by hand |
| Every component renders in ar + en, light + dark | Visual snapshot tests (Playwright) |
| Our own pages pass our scanner | CI runs a Quick Scan on the marketing site and app shell |
