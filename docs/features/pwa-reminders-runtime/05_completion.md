# PWA runtime — dispatch, gates and operational handoff

**PLAN intent revision only. Not implementation completion.** Historical READY report7a9b3e8
(main011c49c) applies only to a07971bd… generic-OS scope; a fresh independent VALIDATE must
cover selected OS meal questions and explicitly opted-in quota snapshot before code. No tests/build/live-delivery results asserted. R0 must freeze actual final main after that fresh validation; observed root checkpoint
03a3794 contains root-owned dependency patches. Historical ede56e05/dbda23f caller audit and
later009051d inactive-session recovery must be reconciled, not treated as latest source. Source in this docs worktree was not merged/refactored by planner. The previous design validation
is preserved with its original scope. Root may validate this plan independently before dispatch.

## Pre-dispatch contract

All five SPARC roles present, requirements/algorithm keys linked, ten acceptance scenarios named.
Independent requirements-validator must record exact spec hash and one row per AC in
`## Criterion scenarios`; code dispatch only after no blocking requirement. Author self-check does
not substitute this report. Each implementation worker gets unique RUN_ID/WORK_UNIT_ID/absolute
TRACE_PATH with prelaunch absence recorded; substantive atomic regular-file terminal receipt is
required before integration. Parent checks every receipt freshness/non-symlink/body/final line.
No chat-only completion is merged. Existing four-feature/email workers own shared files until done.

## Implementation units and file ownership

Bounded units are sequential where schema/contracts/shared files depend; parallelism only after
runtime VALIDATE. Times are sequence/dependencies, not invented calendar estimates.

| Unit | Owner scope / planned files | Depends / result / required evidence |
|---|---|---|
| R0-contract-freeze | plan integrator only: this five-doc pack, dependency pin decision, final source audit | after corrected independent revalidation; freeze actual final main after this intent revision fresh VALIDATE, preserve root-owned03a3794 dependency lock/audit/builder evidence and later recovery/proxy diffs, verify provider-policy provenance (host-only, no preprod path claim); reserve021 PWA (022 payments), freeze contracts/hash |
| R1-public-shell | web worker: new `app/pwa/install-*`, `public/sw.js`, `public/offline.html`, generated allowlist, `icons/apple-touch-icon.png`, focused SW/install tests | after R0; no layout/settings/middleware/source shared edits; capability/offline/private cache tests and icon derivation evidence; existing icon is input, new art out of scope |
| R2-state-api | backend worker: new `src/pwa` repository/routes/boundary + db PWA module, reserved migration, synthetic DB tests | after R0; schema, cookie+origin/idempotency and retained-state bounds; owns no auth/server/bootstrap/erasure/shared redactor files |
| R3-identity-bridge | single integration owner: `auth/link-session-to-account.ts`, `email/store.ts`, `routes/auth-email.ts`, `routes/auth-telegram.ts`, `routes/auth-telegram-browser.ts` challenge+finish, account-delete and recognizer erasure | after R2 and actual final-main R0 freeze; refactor actual caller-held locks/new-account exception BEFORE hook, audit money writers and account/session FK lock modes and cross-actor payment-notification barrier from03, preserve email proof/token/replay/challenge/budget/rollback; DB simultaneous tests, no other writer |
| R4-schedule-sender | sender worker: new api `pwa/schedule`, outbox lease/admission, cleanup, crypto request builder, constrained transport; package lock managed by integrator | after R2 and R3 contract; actual real sender CODE, disabled/live selector plus locally injected NODE_ENV=test fixture constructor; local TLS fixture and crash/429/DNS/private-address tests; no external request |
| R5-ui-settings | frontend worker: new app/pwa preference/capability/budget helpers and tests; settings integration reserved integrator | after R1/R2 and final email UI; optional choice/permission+times, visible OS quota checkbox/defaultfalse, truthful pre-enable preview+shared Russian formatter, current-state refresh, offline/denied/fallback; use native API stubs only |
| R6-wire-integrate | single integration owner: api server/bootstrap, web layout/settings/middleware/next config, config types/env, compose/.env.example/log redactor, package manifests/lock | after R1–R5 terminal valid receipts; only api gets private VAPID/data key names; mode disabled, no real values; merge one shared path at a time; update actual Criterion coverage/tests |
| R7-review-code | independent reviewer, read final spec/hash+validation and final source; code owner fixes | after R6; full appropriate checks, seeded mutation guards, DB concurrency, built browser/offline matrix; report each AC met/not met/unverifiable; blockers fixed before merge |
| A1-controlled-device-activation | separately authorized device/operator work, not an ordinary coding worker | after code review and configured keys/allowlist; opt-in test device only, actual permission/install/click/disable/expiry; no production user subscription enrollment without choices |

R1 and R2 can run concurrently in isolated worktrees from frozen base, with separate trace paths.
R4's transport builder and R5's pure UI can run concurrently only after interfaces/identity hook
are frozen; final admission and mutation race tests require R3 integrated. No worker edits shared
settings/auth/server/compose/migration index in parallel. R6 owns conflict resolution; it does not
cherry-pick a source ref without comparing final email handlers/central link/erasure/quota locks.
This PLAN makes no source merge/cherry-pick and creates no subagents.

## Concurrency and dependency release gates

- Auth: wait final email UI/backend review; new registration requires email proof; domain absent and
  realmail disabled cannot be bypassed by install. Central link hook covers email and Telegram.
- Quota: global budget lock remains FIRST. Retest charge/merge/detach with PWA admission; lifetime10,
  receipt idempotency and existing rates unchanged. PWA never creates/debits free budget on send.
- Erasure/consent: revoke immediately before status/account mutation; delete account-snapshot PWA
  state before final erased; no SET NULL resurrection and no secret under stale session.
- Partner/realpayments: no new partner attribution or subscription rows, rates or financial push.
  Existing explicit-code precedence/financial locks unchanged; future realpayments run reruns shared
  auth/erasure/lock contract and must not reuse personal endpoint as financial delivery channel.
- Schema: coordinator reserves021 PWA and022 payments; ede56e05 index ends020. R0 must recheck
  latest source and reconcile any collision before writing021, never take022 or edit historical
  migrations or production DB. Use isolated test compose name with existing production guard.

## Required acceptance evidence to fill after IMPLEMENT

The eventual `## Criterion coverage` table must contain one real test file/title per AC, opened by
packaged checker. It is intentionally not fabricated in PLAN: future files do not exist yet.

| Criterion | Planned strongest proof (not a test result) |
|---|---|
| AC1 | built browser install-context matrix + physical icon/install checklist |
| AC2 | stubbed browser permission call counter0on mount/denied/disabled + selected preference API |
| AC3 | actual typed OS payload+Russian formatter for show_remaining off/on,0/known/null/Pro; readonly budget barriers; no health/identity; fresh click |
| AC4 | actual PostgreSQL both-order admission/revoke/identity+quota barriers; revoke-first0, admit-first consented snapshot; money/FK progress |
| AC5 | deterministic DST/travel/quiet + two PostgreSQL workers/unique event and caps |
| AC6 | local TLS fixture202/429/404/410/auth/reset/10s/crash; immutable retry admitted_at/day; real encryption bytes |
| AC7 | built SW click with hostile URL+stale B window; fresh no-store auth required |
| AC8 | built SW+CacheStorage inspected after private routes/photos/RSC/offline/user switch/update |
| AC9 | AC9-N1 env-listed public unknown→0calls, AC9-P1 recognized exact pure control; origin/idempotency/DNS pin/secret logs |
| AC10 | test clock90d/30d/24h + erasure/check rollback killer; keyboard and320/375/1280px |

## Deployment Plan

### Pre-Deployment checklist — all pending implementation

- [ ] FRESH independent intent validation on exact new spec hash, no blocker; prior7a9b3e8 READY cannot authorize changed OS copy/payload.
- [ ] All tests appropriate to integrated diff pass; lint/typecheck/build pass Node22.
- [ ] Real PostgreSQL concurrency and seeded negative guard trials pass and restore source.
- [ ] Endpoint policy/keys scoped to api only; security review complete.
- [ ] Built browser SW deny/cache/update behavior and user choice flows pass.
- [ ] No production subscription or job created by test/seed/migration; initial mode disabled.
- [ ] Docs actual test coverage, release runbook and rollback rehearsal updated on final commit.
- [ ] Physical delivery remains separately labelled unverified until A1.

### Deployment Sequence

1. Apply additive migration only in authorized target after backup/readiness checks; deploy api code
   with mode disabled and frontend install/public SW, no key values in Git or image. Schema existence
   is not subscription consent. Database migration/production deploy are outside current PLAN.
2. Verify disabled capabilities, no permission-on-load, no outbound jobs, public cache allowlist and
   preserved anonymous/auth/diary/quota/partner routes. Code readiness can be reported at this point
   with actual gates; enabled delivery remains blocked if no A1 evidence/config.
3. Separately configure VAPID subject/keypair/data keyring and a nonempty subset of the reviewed
   code-owned provider policy through secret channel (never add hosts from env), test
   on explicitly opted-in controlled device under authorized A1, then enable only valid user-selected
   subscriptions. No bulk implicit opt-in or install-triggered registration; delivery may be delayed.

### Rollback Procedure

First set push mode disabled/restart api; admission rejects current mode, no new jobs, queued/leased
skipped; abort/mark unresolved sending unknown, do not resend. Revoke active bindings and wipe
cipher material if needed via reviewed operation, preserving erasure guarantees. Serve a new kill
version at the SAME `/sw.js` URL that removes own public caches and stops cache intercept; merely
removing registration/page code does not retire installed workers. Wait ordinary client lifecycle,
inspect CacheStorage and verify private data absent; no claim immediate device-wide uninstall.
Roll back UI/api only after disabling sender; additive tables may remain empty until explicit later
migration, no destructive automatic schema down. Old code lacks new revoke hook: no live endpoint
may remain active when reverting it. Rehearse all steps in isolated fixture environment first.

## CI/CD and monitoring

Required stages: `test → build → deploy`. Repository commands: `npm test`, `npm run lint`,
`npm run typecheck`, `npm run build`; isolated `npm run test:integration` via existing guarded compose.
No new `deploy.sh` is claimed: existing deployment procedure is used only when independently
authorized. Docs-only PLAN did not run product tests/build, because no product behavior changed.

| Signal | Proposed threshold / action | Source / implemented state |
|---|---|---|
| Response time p99 | >500ms triggers investigate | ручное измерение: isolated run/API metrics; no alert integration added |
| Error rate | >1% triggers investigate | наш журнал counters; no Slack message/integration enabled |
| CPU usage | >80% triggers inspect process | ручное измерение: host metrics; no email alerts enabled |
| PWA provider auth error |401/403 retires only matching installation generation; independent local config invalidity disables all | scoped DB transition; no endpoint-driven global circuit; future implementation |
| Stale sending/cleanup lag | >30s marks unknown; erasure nearing72h escalates | наша БД timestamps; future implementation |
| Outbound while disabled/private cache hit | any occurrence blocks release | local fixture request counter / manual CacheStorage |

Canonical template channel examples PagerDuty/Slack/Email are not installed capabilities; this
plan does not claim them or send messages. Existing rates/log destinations remain unchanged.
Logging: info safe state/count changes; warn closed delivery reason; error config/DB enum without
raw errors. Proposed operational logs≤30days, DB retention from02; aggregation uses existing
process logs, no new external collector. No request URLs/body/endpoint/health/budget data logged.

## Handoff

Development: final source commit/spec hash, isolated environment variables by name, contract map,
one-writer paths, real sender module and tests, explicit missing A1 evidence. QA: synthetic users/
keys only, local transport/DB project, reproducible barriers and mutated guard evidence, built
browser fixture, actual screenshot/device versions when measured. Operations: secret ownership,
key rotation/re-opt-in, disabled mode verification, TTL/retry/unknown semantics, cleanup/erasure
lag and rehearsed SW kill rollback. No live credentials or private monetization research attached.

## Actual PLAN checks and remaining blockers

Mechanical results are recorded in the atomic private receipt for RUN_ID `pwa-runtime-20261209`,
WORK_UNIT_ID `plan` for the first pack and `plan-revision` for this correction; separate parent
run manifests/atomic receipts preserve their own exact command statuses/source/spec hashes.
Frozen reports b4dcf260/7a9b3e8 are not authored/edited by this intent unit. Prior READY is historical
for a07971bd…; fresh independent VALIDATE must cover OS meal+opted-in quota payload and read-only
admission snapshot on this new spec hash. RV-PWAR-01..04/provider/lock safeguards remain required. External blockers: no configured VAPID/data
keyring/endpoint hosts and no opted-in physical device measurement; they block LIVE-ACTIVATION,
not writing/testing the real sender CODE after independent requirements VALIDATE. Email domain
absence blocks live email only, not anonymous install. Product runtime readiness remains pending
R0–R7 and cannot inherit old design READY. No production edits or sends were made.
