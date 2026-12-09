# Requirements Testability Analysis — PWA runtime revalidation
Spec revision: sha256:a07971bd08cd7e7018ef220f551c772e5d32736d11b7240c232fb5b936a7ae63

Date: 2026-12-09. Independent Codex revalidation of author correction
`777cca08242a91331044f3acb127d26f0bc79e24`, cherry-picked here as `d643e15` on initial validator
commit `b4dcf26078e7f8a330b06606908da346c9ae5d8f`. This worktree's product source remains
`312544a`; the plan's author additionally audited email-integrated `ede56e05`. I read the relevant
later source snapshots with git show, including `009051d`'s auth/me recovery change, without
merging product source. R0 must freeze actual final main after the four-feature release and its
pending final review; neither ede56e05 nor 009051d is asserted to be the eventual latest source.

## Verdict

**READY for implementation planning/dispatch after R0's stated freeze gates; zero blocking
requirements findings.** The one prior blocker is resolved at requirements level. Four stories,
ten AC and ten named scenarios have no Testable/Completeness/Traceability zero. Weighted base
average 85.75/100; this score does not establish any running behavior or waive implementation checks.
R1–R7, integration review, deployment and A1 actual delivery are still unperformed gates.

The first NEEDS WORK report is archived byte-for-byte as
[initial-validation-report.md](initial-validation-report.md), SHA-256
`4583ff469849ee18c3eebfe4bbcad6c7c67325c5d02b240cf9f5ecc3ea737e03`.
It remains correct for old spec `146227577bfa66e88fbebda8f0df3feed8bd19de965c24e20b8a9544ebc5a60c`;
this report supersedes its verdict only for the new specification hash above. The old design-stage
specification/report also remain unchanged and do not supply runtime evidence.

## Independent finding closure

| Finding | Disposition | Actual corrected requirement evidence |
|---|---|---|
| RV-PWAR-01, env-defined endpoint universe | CLOSED for requirements | FR6 explicitly names code-owned version webpush-providers-20261209-v1 with exactly web.push.apple.com, fcm.googleapis.com and updates.push.services.mozilla.com. N4_PUSH_ALLOWED_HOSTS selects only a nonempty subset. Unknown/missing/empty/unmapped/wildcard/env expansion refuses live startup/capability. 02 registration/send applies both memberships before DNS; 03 registry, 04 invalid-state matrix and OpenSpec agree. AC9-N1/P1 define pure negative/positive controls. |
| RV-PWAR-02, cooldown/admission ambiguity | CLOSED for requirements | FR5, AC5, 02 ScheduleAndClaim and AdmitAndSend, 03 model, 04 fixtures and OpenSpec now agree: 20h per installation+category; two distinct first admissions per installation+UTC day. Original admitted_at/day and category.last_admitted_at survive retry, including midnight. Network attempts remain a separate counter. |
| RV-PWAR-03, hook cannot reorder caller-held locks | CLOSED as a planning clarification; implementation proof pending | 03 actual-caller table lists email store issuing/consumer sessions, login/logout, both Telegram callers/challenge/replay and erasure. It documents proof-before-new-account creation exception and requires R3 caller refactor before hook. 05 gives R3 all affected files and 04 requires explicit/implicit FK lock inspection and rollback/barrier tests. No current lock order or deadlock freedom is claimed as already implemented. |

Provider acceptance has two distinct controls. AC9-N1 quotes a syntactically valid public
`https://example.com/push/synthetic` outside the code universe, even when env-listed: “live
startup/capability refusal и0 DNS/HTTP requests”. AC9-P1 quotes recognized exact
`updates.push.services.mozilla.com`: “subset проходит pure policy validation с синтетическим
subscription, без обращения к Mozilla.” Both now exist in the spec itself and are carried through
algorithms/refinement/OpenSpec. They are required future controls, not tests run by this validator.
The injected local fixture constructor additionally requires NODE_ENV=test; the live factory cannot
receive a bypass and NODE_ENV/env hostname alone cannot authorize one.

Nonblocking source-scope note RV-PWAR-04: 03's FCM table says preprod is excluded, but the cited
Chromium constant also puts /preprod/wp/ on the same recognized fcm.googleapis.com host. Exact-host
membership alone does not exclude that path. R0 should correct the exclusion wording unless it
deliberately defines a separate reviewed path rule; keep opaque production subscription URLs intact.
This does not reopen RV-PWAR-01: no outside hostname enters the code-owned universe, and staging
support is neither required nor claimed as tested. Do not claim host policy proves path validity.

## Source audit and implementation obligations

**R3 must audit money writers as well as identity writers.** This is a bounded implementation
obligation under the existing 03 explicit/implicit-lock audit, 04 partner webhook/erasure interaction
and PostgreSQL barrier contract. It is not a newly reproduced production defect or a reason to add
a broad new feature. The revised plan already requires the relevant audit and tests; no further
specification revision is needed merely to name the following concrete case in the handoff.

- Opened payments-webhook applyPayment/applyRefund: money writers take account FOR NO KEY UPDATE
  and do not take the global scan-budget advisory lock. Notification insertion can reference a
  different partner account through its foreign key. Migration019 and the first-paid attribution
  flow add further account/financial FK participants. “Budget gate serializes identity paths” is
  correct; extending that statement to money writers would be false.
- R3 must inventory actual account/session FK lock modes and write conflicts on final source. Prefer
  the weakest sufficient mode where keys are unchanged; avoid gratuitous FOR UPDATE strength that
  blocks foreign KEY SHARE while another transaction holds a different account. Preserve status,
  consent, actor and budget serialization, row-write exclusion and true delete/key-change needs.
  Do not weaken locks blindly or add the budget lock to money writers as an unreviewed shortcut.
- Required new cross-actor barrier: a PWA/link/erase transaction locks account A then needs B/session
  participants while a payment for B reaches a notification FK to A. Force both interleavings on
  real isolated PostgreSQL, assert both complete or intentionally serialize without deadlock, with
  correct notification/entitlement/revocation state and full rollback on refusal. A global-lock-only
  progress test and two sequential happy paths cannot prove this interaction.
- Existing tests were **read, not run**: partner-cabinet-fixes contains “AC10 crossed partner payments
  do not deadlock notification account foreign keys” and “AC10 payment progresses while auth
  erasure holds global scan budget lock”. They explain the seam and must continue passing, but
  neither alone exercises new PWA account/session locks. R3/R7 must add the new barrier scenario.

This interpretation follows the conflict table: FOR UPDATE conflicts with KEY SHARE; NO KEY UPDATE
permits KEY SHARE while still conflicting with competing row updates. Actual implicit locks must be
checked alongside explicit SQL. [PostgreSQL16 locking documentation](https://www.postgresql.org/docs/16/explicit-locking.html)

Further source boundaries rechecked: central link changes session.account_id inside the caller
transaction; logout retains the cookie, so server actor+account snapshot+generation remain mandatory.
Email completeRegistration still consumes proof before account/link; issuing and consuming sessions
must both be locked/rechecked. Telegram browser challenge/replay stays atomic before identity mutation.
Account-delete/recognizer erasure retain global-first/status/photo-purge guarantees. API limiter is
onRequest before parse; PWA privacy/boundary hooks still need wiring. Public shell still cannot cache
nonce SSR HTML, RSC, API/auth/diary/settings/result/photos or queries before lookup/write. Current
budget is lifetime Free10 with partial-history unknowns, supplied by auth/me rather than the worker.

`009051d` changes auth/me's inactive-binding reply to authenticated=false plus
session_reset_required=true; it does not change the audited auth transaction/lock bodies. R0/R5/R6
must preserve that later recovery state and shared email UI: an inactive binding is not evidence of
a usable anonymous session or permission to show a cached budget. The final review of that fix is
outside this revalidation. R0 explicitly reconciles all later main diffs before freezing source.

## Weighted rubric

Same prescribed INVEST50 + SMART30 + Quality20 rubric as the initial independent report, reapplied
to this revision. INVEST order: Independent/Negotiable/Valuable/Estimable/Small/Testable. SMART:
Specific/Measurable/Achievable/Relevant/Time-bound. Quality: Traceability/Completeness. Specific
security +5 and existing growth-trace +5 are outside the base, not shifted weights.

| Story | AC assessed | INVEST /50 | SMART /30 | Quality /20 | Base /100 | Security | Growth | Adjusted points | Status |
|---|---|---|---|---|---|---|---|---|---|
| US-PWAR-1 anonymous install | AC1, AC8 | 8/8/10/8/8/8 = 50 | 6/8/6/5/0 = 25 | 10/10 = 20 | 95 | +5 | +5 | 105 | READY |
| US-PWAR-2 explicit choices | AC2, AC3, AC5 | 0/8/10/8/0/8 = 34 | 6/8/6/5/5 = 30 | 10/10 = 20 | 84 | +5 | +5 | 94 | READY |
| US-PWAR-3 shared-device privacy | AC3, AC4, AC7, AC8, AC9 | 0/8/10/8/0/8 = 34 | 6/8/6/5/5 = 30 | 10/10 = 20 | 84 | +5 | +5 | 94 | READY |
| US-PWAR-4 bounded sender/cleanup | AC5, AC6, AC9, AC10 | 0/8/10/4/0/8 = 30 | 6/8/6/5/5 = 30 | 10/10 = 20 | 80 | +5 | +5 | 90 | READY |

Base average85.75; adjusted average95.75. Adjusted points can exceed100 because the two bonuses
are explicitly outside the100-point base. Dependencies still cost Independent=0 for stories2–4;
separate receipts do not make integration independent. Small=0 there means sprint fit is not
established by supplied capacity, not an invented duration or a veto. Sender estimation remains4
until R0 dependency pin/audit/interface freeze. Story1 lacks a response-duration criterion, so
Time-bound=0 without being untestable. Other timing scores follow explicit ordering/expiry/deadline/
retention windows. Safety rules coexist with negotiable user choices. Security bonus is supported
by origin/cookies/schema/ownership/encryption/generation/cache/network boundaries; growth bonus by
all seven discovery seed requirements traced in root Specification. No performance/product result
is inferred from a requirement score.

## Acceptance evidence for the blocking floor

Actual quotes from current `01_specification.md` → Acceptance Criteria follow. These support
Testable=8 and Completeness=10 for the associated story sets: happy paths, errors and edges all
exist. Traceability=10 depends on the complete next table. No quote is replaced by a score alone.

| Criterion | Quoted current acceptance text |
|---|---|
| AC-pwa-reminders-runtime-1 | “Then показана честная инструкция/реальный prompt, иконка проверяема и анонимный путь доступен; нажатие CTA не доказывает установленность и не создаёт аккаунт.” |
| AC-pwa-reminders-runtime-2 | “Then permission не запрашивается на mount, denied/disabled не дают enabled, granted требует подтверждённой сервером текущей привязки и выбранных настроек.” |
| AC-pwa-reminders-runtime-3 | “Then показан свежий допустимый остаток/неизвестно и локальный вопрос; OS payload/copy не содержат бюджета/здоровья/личности, квота и тарифы не меняются и при нуле нет free обещания.” |
| AC-pwa-reminders-runtime-4 | “Then возможен только текущий generation; чужая мутация404, старые queued отменены, secret стёрт; старый допуск может завершить только нейтральный push, его клик не показывает A пользователю B.” |
| AC-pwa-reminders-runtime-5 | “Then выполняются правила DST, актуальная версия, dedup вне версии/поколения,20h cooldown per installation+category и2 distinct admissions per installation+UTC-day; retry сохраняет original admitted_at/его день, не добавляет второй admission. Нет catch-up; день дневника не меняется.” |
| AC-pwa-reminders-runtime-6 | “Then disabled даёт0 запросов, live-invalid отказывает при старте, retry ограничен условиями, expired subscription очищена и ambiguous sending не переотправляется; accepted≠delivered.” |
| AC-pwa-reminders-runtime-7 | “Then content code-owned, цель только APP_ORIGIN/?reminder=1, stale скрыт, focus не доказывает личность, UI очищается и no-store auth/me предшествует вопросу/остатку.” |
| AC-pwa-reminders-runtime-8 | “Then ни один private response/URL/токен не записан; только точный public allowlist и нейтральный offline fallback, private deny действует до чтения/записи; update не обслуживает старый shell A.” |
| AC-pwa-reminders-runtime-9 | “Then rate до parse, origin/actor/ownership до записи, лишние поля/URL отклонены, idempotency не раскрывает другой generation, endpoint не переезжает между чужими установками и сетевой вызов не достигает localhost/private IP/redirect; логи не содержат секретов.” |
| AC-pwa-reminders-runtime-10 | “Then secrets/tombstones очищены по срокам, erasure не ждёт30д, disabled не копит due, rollback оставляет kill worker и public caches очищаются; есть labels/focus/44px и честный fallback.” |

## Criterion scenarios

| Criterion | Scenario |
|---|---|
| AC-pwa-reminders-runtime-1 | SC-PWAR-1 Install without registration |
| AC-pwa-reminders-runtime-2 | SC-PWAR-2 Optional permission and explicit choices |
| AC-pwa-reminders-runtime-3 | SC-PWAR-3 Budget inside and neutral outside |
| AC-pwa-reminders-runtime-4 | SC-PWAR-4 Shared device and atomic identity revocation |
| AC-pwa-reminders-runtime-5 | SC-PWAR-5 DST, quiet, edit and duplicate worker |
| AC-pwa-reminders-runtime-6 | SC-PWAR-6 Sender and bounded failures |
| AC-pwa-reminders-runtime-7 | SC-PWAR-7 Fixed notification click and fresh auth |
| AC-pwa-reminders-runtime-8 | SC-PWAR-8 No private cache across users |
| AC-pwa-reminders-runtime-9 | SC-PWAR-9 Malformed, forged and repeated mutations |
| AC-pwa-reminders-runtime-10 | SC-PWAR-10 Cleanup, rollback and accessible fallback |

## Generated scenario refinements — required future tests

Each row states Given → When → Then, with the canonical scenario retained above. These are test
designs, not executed results. The archived full Gherkin refinements also remain available.

| Story / case | Named scenario and required observable result |
|---|---|
| US1 happy | Anonymous observed-context install: given no account in Safari/Home Screen/Android/WebView, when install is selected, then actual guidance/prompt and anonymous continuation, no account creation. |
| US1 error | Dismissed/unsupported install: given no install event or dismissed prompt, when returning, then no installed=true assertion, capture remains available. |
| US1 error/edge | Public offline shell after A/B/update: given private routes/API/RSC/photo visited and stale private entries seeded, when offline or updating, then deny precedes reads/writes, only exact public assets and neutral fallback. |
| US2 happy | Explicit lunch and dinner: given confirmed independent categories/times/IANA zone/quiet values, when direct stubbed granted gesture and server commit succeed, then only selected current-generation settings are enabled. |
| US2 errors | Denied/default/unsupported/disabled and save failure: given each capability state, when mount or failed enable occurs, then no mount prompt or enabled state, failed newly created local subscription unsubscribes best effort. |
| US2 edge | Fresh budget matrix: given 3/null/0/Pro or auth failure, when fixed entry opens, then no-store auth clears prior state before optional remaining/question; unknown/exhausted/Pro never become free10 or daily refill. |
| US2 edge | Category cooldown and midnight retry: given lunch then dinner and an explicit429 retry crossing midnight, when admission retries, then category cooldowns are independent, original admitted_at/day immutable, daily distinct cap remains2. |
| US3 happy/edge | Identity race both orders: given leased/sending A and logout/loginB/confirm/Telegram/erase/withdraw at DB barriers, when each winner commits, then revoked-first sends0; admitted-first may finish neutral, fresh click never shows A to B. |
| US3 auth bypass | Forged actor/install proof: given missing/foreign cookies or a known UUID, when mutation/read runs, then401/404 before writes and no endpoint owner disclosure. |
| US3 cross-tenant | Endpoint collision and stale replay: given B claims A's endpoint or an old-generation receipt, when saving/replaying, then generic409/no transfer/no old response, no rebind from UUID. |
| US3 injection | SQL/HTML/URL or unknown owner fields and cross-site Origin: when strict mutation/payload handling runs, then rejection or code-owned text/target only; no raw endpoint/key/cookie/Error.message in logs. |
| US3 rate | Five install or twenty IP mutations consumed within minute: when next malformed body arrives, then429 before parse and receipt write; existing auth rates unchanged. |
| US3 click error | Hostile URL/stale event/open B window: when click handles payload, then fixed APP_ORIGIN entry navigated before focus/open fallback and fresh auth/me precedes UI. |
| US4 happy | Real encrypted builder/local TLS: given synthetic keys/injected test constructor, when documented2xx returns, then bounded VAPID/aes128gcm/TTL request bytes verified locally; accepted never called delivered. |
| US4 errors | Disabled/live-invalid/unsupported public host: when configuration/policy runs, then unavailable/refusal and0requests; AC9-N1 env-listed public unknown gives0DNS/HTTP; AC9-P1 recognized selected exact host passes pure policy with0provider calls. |
| US4 errors | Provider401/403/404/410/429/reset/5xx/timeout/crash: when fixture runs, then circuit/retire/bounded explicit retry or terminal unknown; ambiguous sending never reclaimed. |
| US4 edge | DST/travel/quiet/pause/edit/two workers: when due/gap/fold/expiry occurs, then selected future local occurrence, unique category/date, no catch-up and no duplicate admission. |
| US4 edge | Erasure/retention/kill rollback/accessibility: given90d idle/null expiry/30d tombstone/24h receipt and disabled restart, when cleanup/rollback or UI runs, then bounded expiry, immediate erasure, same-URL kill worker and labels/focus/44px at320/375/1280. |
| US3/4 integration | Cross-actor payment notification FK barrier: given PWA account A/B participants and money writer B→notification A, when both actual transactions interleave, then no deadlock/partial financial or identity state; prove real row/FK interactions beyond budget-only exclusion. |

Mandatory applicable security classes are explicit: auth bypass, injection, cross-tenant access and
rate limiting. No new PWA login endpoint is invented. Actual tests must use the layers in04:
isolated PostgreSQL for shared state, local encrypted transport, and a built HTTPS browser with
stubbed native APIs plus CacheStorage inspection. Physical native/device behavior is A1.

## Independent current primary-source checks

Opened on2026-12-09. No provider push request, subscription or DNS probe was performed.

| Provider/policy | Independently verified evidence | What remains unknown |
|---|---|---|
| Apple exact member | [Apple server preparation](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers.md) documents the provider-controlled *.push.apple.com namespace. The plan selects only web.push.apple.com and explicitly disclaims an exhaustive source-proven exact list. | This narrower code policy does not prove a controlled iPhone subscription uses that hostname, works from this host or delivers. Other family hosts remain unsupported until reviewed code-policy revision; A1 compatibility unconfirmed. |
| Chromium FCM | [Tagged Chromium source](https://chromium.googlesource.com/chromium/src/+/refs/tags/141.0.7390.94/components/push_messaging/push_messaging_constants.cc) names fcm.googleapis.com for production /wp/ and /fcm/send/. Staging host is distinct. | Tagged primary source supports hostname provenance, not universal current-browser endpoint selection, subscribed token validity or network reachability. Same-host staging paths are not a supported product promise; R0/transport preserve opaque production subscription path and policy. |
| Mozilla Autopush | [Current provider HTTP documentation](https://mozilla-services.github.io/autopush-rs/http.html) names updates.push.services.mozilla.com/wpush/v1/... and warns that opaque endpoint URLs can change. | Store full validated endpoint; unsupported future hostname requires code review. No live token/delivery/endpoint contact established. |

Apple namespace provenance is sufficient for a deliberately narrower code-owned policy because the
plan makes no false exact-endpoint compatibility claim. An absent actual endpoint/key/device is an
activation unknown, not permission to enlarge trust through environment. All recognized hosts still
need DNS-public-address validation, pinning, SNI/certificate verification and no redirect/proxy.
Prior independently checked Home Screen/direct-gesture/feature-detection browser semantics remain
applicable; no iPhone/native install or OS permission test is claimed from those docs.

## Dispatch and remaining gates

R0 freezes the final reviewed four-feature/email source, including later changes after ede56e05/
009051d, checks provider registry/provenance and published dependency integrity/security/API, and
rechecks migration index. Migration021 is reserved for PWA,022 for payments; any collision returns
to coordinator reconciliation, not silent renumbering/history edits. Readiness here accepts the
requirements; it does not mark R0 completed or accept a stale source freeze.

After R0, R1 public shell and R2 state/API can run separately; R3 single owner performs caller/lock
refactor and revocation tests including the explicit money/FK barrier above. R4 real sender and R5
UI use frozen interfaces; R6 alone wires shared layout/settings/CSP/server/config/compose/lockfile;
R7 reviews integrated source against this exact spec/report and real test evidence. Every worker
needs a unique fresh substantive atomic regular terminal receipt, consumed before integration.
No code approval follows from individual unit assertions or a traceability count alone.

Actual checks for this report-only unit: immutable p-replicator1.13.2 scoped regular-copy view with
source SHA manifest passes --traceability, --report-revision and --criterion-scenarios:20claims,
6algorithms,10AC rows, no gaps/inconclusive; strict noninteractive OpenSpec validation passes;
dz --static skill layout and root growth trace pass; git whitespace checks pass. Private revalidation
checks.json/source-hashes.json contain argv/status/output and byte identities. The archived initial
report is byte-equal to b4dcf260. No product test/build, DB barrier, crypto/network fixture, SW/cache
inspection, native API or real provider/device test was executed by this validator.

Anonymous install and use, optional selected categories/times, fresh in-app count/question, neutral
OS copy, lifetime Free10 and email proof remain in scope. Real sender CODE is still required; fake
transport alone cannot satisfy R4/R7. Deployment starts disabled; secrets, configured live delivery,
physical iPhone and A1 remain separately unverified. No production, source, database, secret, email,
DNS configuration or deployment mutation was made by this report-only unit.
