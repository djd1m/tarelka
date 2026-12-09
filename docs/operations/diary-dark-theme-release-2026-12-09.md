# Diary photographs, dark theme and lifetime Free trial — release 2026-12-09

Published to https://тарелка.site/ on 2026-12-09, verified at18:35 UTC.
Application source revision: `857f770`. Later commits before rollout add evidence and design documents.

The diary now follows the approved dark prototype: actual day calories/macros and streak,
photographs where available, a neutral absent-photo state, clearly outlined date/settings controls
and a yellow recognition action. Each meal is one keyboard-accessible link to its existing result.
Unknown masses remain unknown; no prototype food, goals or meal times enter application data.

GET diary adds nullable protected same-origin photo paths using metadata joins in the existing
read-only snapshot. It performs no per-entry storage call and exposes no S3 object keys or signed
URLs. Image retrieval rechecks original-device/same-active-account ownership. Purged or unavailable
images leave saved diary numbers and navigation usable. Dates retain Moscow semantics, cancellation
and generation guards. Independent review additionally fixed a desktop calendar center-click failure
and a date-maximum hydration mismatch across Moscow midnight.

The separately approved quota change was released coherently: Free has ten lifetime recognition
attempts across known linked sessions, with no daily refill; Pro retains100/day. Provider failures
and clarification attempts follow the existing attempt-based accounting. Logout retains the anonymous
budget; known identities merge without repeated sums. Unknown historical usage is exposed as unknown
rather than an invented exact count. A new unlinked anonymous identity is not fingerprinted.
Settings now always offers Subscription; Free exhaustion leads to the appropriate Pro path, while
global/paid daily safety limits are not advertised as a Free-trial upsell.

## Pipeline and evidence

- p-replicator PLAN → VALIDATE → IMPLEMENT → REVIEW completed for the diary. Eight criteria have
  named scenarios, actual test paths/titles and a specification-bound independent review.
- OpenSpec `diary-dark-theme` strict validation passed. dz checked project skill layout and supplied
  an adversarial review brief; that brief was followed by an independent Codex reviewer.
- Global specification/pseudocode traceability passed14 contours. The diary's scoped completion,
  report revision, criterion-scenario and review-contract gates passed. Historical project-wide
  missing/stale validation reports are not represented as passed; see `docs/toolkit-map.md`.
- 851 unit/guard checks passed; two pre-existing skips. TypeScript and ESLint passed. Selected
  PostgreSQL integration/concurrency suite:82 checks in11 files. Separate API delivery proved
  exactly five SQL commands for both one and eight entries and red/green owner-predicate mutation.
- Fixed-source browser run:43 scenario groups, Chromium/WebKit at320/375/1280px, including image
  failure, unsafe URL refusal, real values, keyboard/touch navigation, states, date bounds/races and
  actual Chromium picker opening from the center. Main-content computed text contrast passed.
- Additional independent Chromium/WebKit checks cover midnight hydration and native-picker fallback.
  A physical iPhone and WebKit's actual system-dialog visibility were not established by emulation.
- Production HTTPS smoke passed in both engines at375px with the real CSP and synthetic API/photo
  fixtures. These screenshots do not claim access to a real user's session or food records.
- Public health/database returned OK; the supplied public shared JPEG returned200 after rollout.
  Support remains a307 to `https://t.me/tarelka2support_bot`. Settings includes `/pro`; published Pro
  copy states ten Free attempts for all time. API and web payment modes remain `fake`.

The older real-MinIO erasure suite was not executed successfully: its fixture was absent and the
historical image registries refused retrieval. The clean82-check suite excludes that file; this
release does not claim a new real-store physical-deletion test. Existing Cloud.ru configuration
was preserved, and public shared-image retrieval was verified.

## Deployment and rollback

All three images were built from a clean checkout, excluding untracked workspace files and secrets:
`n4-tarelka-{web,api,recognizer}:diary-trial-20261209`. API and worker were quiesced before a private
database/config backup and migration017. The post-migration check found no missing device/account
budgets; application migration journal reached17. All application containers became healthy.

Previous image overrides and backups are private under `/var/lib/tarelka/diary-pipeline-20261209/release/`.
The deployment script restores the prior image override on failure while retaining additive schema.
No production rollback or destructive database restore was needed or executed. Do not remove accepted
trial usage when rolling application images back. Exact receipts, logs and synthetic browser artifacts
remain private; the repository contains reusable harnesses in `scripts/qa/`.

PWA installation/push, Resend email verification and the feature-board are separate design/backlog
work. This release adds no real permission prompt, email delivery or push notification.
