# 07 — Legal and resilience (protecting the business)

Status: draft · 2026-10-28 · Legal items are a checklist for a lawyer in the company's country, not legal advice.

## Contents

- [1. Legal protection](#1-legal-protection)
- [2. Protecting our own accounts](#2-protecting-our-own-accounts)
- [3. Protecting our money](#3-protecting-our-money)
- [4. Staying up when something fails](#4-staying-up-when-something-fails)
- [5. Reputation](#5-reputation)
- [6. Keep less data](#6-keep-less-data)
- [Phase plan](#phase-plan)
- [Rules enforced in code](#rules-enforced-in-code)

## 1. Legal protection

### Documents (lawyer review before the first paid audit)

| Document | Must say |
|---|---|
| **Terms of service** | The report is a **readiness review against a published checklist**, not a guarantee or certification · liability capped (e.g. at fees paid in the last 12 months — lawyer to set) · no liability for indirect losses · customer warrants they own or are authorised to test every domain they submit, and indemnifies us if not · **agencies warrant each client authorised the testing** · customer is responsible for the production actions they allow and for declaring an environment as "test" · acceptable use (no testing others' sites, no abuse, no reverse engineering) · our right to refuse or stop scans · **disputes and refunds:** a disputed finding is re-verified; if we were wrong it is removed and the customer gets a credit; failed scans follow the failure-handling rules |
| **Privacy policy** (our product) | What we collect, why, where it is stored (region), retention, sub-processors, user rights, contact |
| **Data processing agreement (DPA)** — before the first paid audit | We process the customer's users' data only to test; **sub-processor list by country** (cloud, AI provider, reputation lookup, CDN/WAF, error tracking, inbound email); security measures (link to [06](06-security.md)); breach notification time; deletion on request; cross-border transfer terms; AI-off mode for customers who forbid foreign AI processing; for agencies: agency = processor for its client, we = sub-processor; **anonymous learning**: we keep generic bug-type patterns learned from scans (no customer data, not identifiable) to improve the service |
| **Report disclaimer** (every report, both files — cannot be removed by white-labelling) | What was covered, what was not, scan date, environment and egress country, that results reflect the site at that time only, not a guarantee |
| **Outreach notice** (free scans of sites we don't own) | Passive public-page review only, sent privately to the owner, opt-out link |

Wording rule: never "certified", "guaranteed", "100% secure", "bug-free" anywhere — product, reports, marketing.

### US customers

Before selling in the US (lawyer review, US-qualified): terms governing law and venue for US customers, US privacy notice (incl. California CCPA/CPRA where it applies), sales-tax treatment of our own service, and marketing wording about accessibility (say "WCAG 2.2 AA review", never "ADA compliant"). US buyers often ask for SOC 2 earlier than MENA buyers — revisit SOC 2 timing when US revenue starts.

### Proof of consent

For every scan we keep an **immutable consent record**:
- who verified the domain, how (DNS / meta / file), when;
- who ticked each production permission and the cleanup option, when, from which IP;
- the environment attestation (if "test" was declared) and submission caps shown;
- the terms version the user accepted;
- the scan configuration actually used.

Kept for the life of the account + a retention period set by the lawyer, together with the **created-records ledger and the log of every write request we made** (so any "your agent did X" claim can be checked). Shown in the account so the customer sees it too.

### Insurance

- **Professional liability (E&O)** and **cyber insurance** before or with the first paying customers; check what local brokers offer for software/QA services.

## 2. Protecting our own accounts

The founder's accounts are the crown jewels: whoever owns them owns the company.

- **Hardware security keys** (e.g. YubiKey, two of them — one as backup) on: domain registrar, DNS, cloud, GitHub, email, AI provider, payment provider, password manager.
- **Registrar lock** on every domain; auto-renew on; renewal reminders.
- A **password manager** for all company secrets; no shared or reused passwords.
- Our domain's email: **SPF, DKIM, DMARC** (`p=reject` once stable) — we check this for customers, we must pass it.
- **Separate domains and IPs:**
  - `main brand domain` — website, app, company email.
  - `scanner domain` — scanner user agent contact page, test inboxes (`qa-test+…@`), egress identity.
  - Scanner egress IPs separate from app/email IPs. If the scanner gets blocklisted somewhere, the brand, app and email are unaffected.

## 3. Protecting our money

- **Hard spending limits** at the AI provider and cloud provider (where offered), plus our own limits in the budget ledger; alerts at 50 / 80 / 100%.
- Per-account and per-scan caps already in [02 § Cost control](02-architecture.md#cost-control-the-ai-ladder); a **global daily cap** on top.
- **Kill switch** (admin console): one action that
  1. pauses all new scans,
  2. stops running agent sessions safely (finishing the current step, saving checkpoints),
  3. leaves AI-free detectors and the web app running.
  Separate switches: all scans · AI only · one customer · one target domain.
- Anomaly alerts: AI spend per hour, scans per hour, one account using far more than its plan.

## 4. Staying up when something fails

| Failure | Plan |
|---|---|
| Database loss/corruption | Automated encrypted backups + point-in-time recovery; **restore tested monthly** |
| Object storage loss | Versioning on artifacts bucket; critical reports also kept as JSON in the database |
| Cloud region outage | Recovery plan: infrastructure as code, restore to a second region; target recovery time documented |
| AI provider down or slow | Deterministic levels (L0/L1, replay) keep running; AI work queues and retries; reports marked partial if needed; second provider evaluated as fallback (prompts kept provider-neutral where possible) |
| Our bug breaks scans | Feature flags; roll back quickly; failed scans re-run free ([02 § Failure handling](02-architecture.md#failure-handling)) |
| Founder unavailable | Runbooks in the repo; status page updated automatically from health checks |

- **Status page** (separate hosting from our app) showing app, API, scanning and AI status.
- **Runbooks** for: restore from backup, rotate a leaked secret, kill switch, customer data deletion, incident notification.

## 5. Reputation

- Free-scan reports about sites we don't own go **privately to the owner only** — never published, never shared with third parties, never used in marketing without written permission (anonymised statistics only).
- Security findings on someone else's site follow **responsible disclosure**: private, factual, no exploitation, no public mention.
- Our own product: **`/.well-known/security.txt`** and a **vulnerability reporting page** with a response promise; later a bug bounty.
- Public claims (accuracy, coverage) only with numbers from the real quality set ([04 § Quality measurement](04-roadmap.md#quality-measurement)).

## 6. Keep less data

Data we don't keep can't leak.
- **Auto-delete site credentials** when an Audit's **re-test window ends** (default on for one-time audits, so re-tests still work; Monitor keeps them, encrypted).
- Videos, traces, HAR: 30 days by default, configurable shorter.
- Screenshots sent to the AI: redacted, not stored by us beyond the evidence pack.
- Free-scan data for unverified sites: deleted after 30 days unless the owner signs up.
- Account deletion removes everything except what law or the consent record requires.

## Phase plan

| Phase | Work |
|---|---|
| 0 | Hardware keys + registrar lock + password manager; separate scanner domain; spending limits + alerts; kill switch (all scans / AI only); backups on |
| 1 | Consent records; report disclaimer; outreach notice + opt-out; SPF/DKIM/DMARC on our domains; status page; security.txt; free-scan data retention |
| 2 | Terms of service (incl. disputes/refunds, agency warranty), privacy policy, DPA with sub-processors by country, reviewed by a lawyer **before the first paid audit**; insurance quotes; credential auto-delete at end of re-test window; restore test; runbooks; per-customer/per-domain kill switches |
| 3+ | Second-region recovery drill; AI provider fallback evaluation; bug bounty |

## Rules enforced in code

| Rule | Check |
|---|---|
| No scan without a consent record | Scheduler refuses scans whose consent record is missing or references outdated terms |
| Forbidden wording never ships | Lint over report templates and marketing copy for "guarantee", "certified", "100%", "bug-free" (and Arabic equivalents: مضمون، معتمد، خالٍ من الأخطاء) |
| Spending can't run away | Ledger blocks model calls over per-scan, per-account and global caps |
| Kill switch works | Automated test: trigger switch → no new agent steps within N seconds, checkpoints saved |
| Data retention runs | Daily job + alert if any artifact older than its retention exists |
| Restores actually work | Monthly automated restore into a scratch database + row count checks |
