# Proov — proovqa.com

Give us your website. AI agents walk it like a senior QA engineer and report **only bugs proven to be real** — a full-site **audit**, or a **feature test** that runs on every release to be your QA layer. Global core with regional packs: English/US and Arabic/RTL + Middle East (payments, platforms, Gulf hosting) at launch.

Status: **running locally** · 2026-10-30 — full-site scans (including the pages behind a saved test login), every form case by case, recorded flows replayed in every scan, the site's API, many users at once, visitor settings (dark mode, reduce motion, a phone on 4G, a visitor in Saudi Arabia), consent and trackers, AI-search readiness, third-party outages, video + trace for bugs, reports and a dashboard in Arabic and English, monitoring, pull-request previews, a Playwright test download and an MCP server work end to end; the AI flow agent waits for the Claude key. See [STATUS.md](STATUS.md) and [RUNNING.md](RUNNING.md).

| Doc | What it answers |
|---|---|
| [01 Product](docs/01-product.md) | What we sell, to whom, pricing hypotheses, principles, go-to-market |
| [02 Architecture](docs/02-architecture.md) | How it works end to end: pipeline, agent loop, cost control, auth, payments, safety, data, stack |
| [03 Rulebook](docs/03-rulebook.md) | How the agent tests: sessions, coverage, input design, oracles, verification, severity, detectors, RTL |
| [04 Roadmap](docs/04-roadmap.md) | Build phases, quality measurement (bug zoo), roles, risks, decisions |
| [05 Design system](docs/05-design-system.md) | Our own look: Linear/Framer direction, one token source, Arabic/RTL-first |
| [06 Security](docs/06-security.md) | What we hold, threat model (incl. prompt injection, SSRF), controls, phase plan |
| [07 Legal and resilience](docs/07-legal-and-resilience.md) | Terms, consent records, insurance, founder accounts, spending limits, kill switch, backups, reputation, data minimisation |

Research behind this plan: `/home/laith/shophawk/reports/AI QA agent competitor teardown.md` and the [competitor synthesis](docs/research/competitors/README.md) (Testers.ai, QA.tech, TestSprite, Momentic, QA Wolf, Fix AI; re-checked 2026-10-29).
