# Requirements Testability Analysis — PWA runtime
Spec revision: sha256:146227577bfa66e88fbebda8f0df3feed8bd19de965c24e20b8a9544ebc5a60c

Date: 2026-12-09. Independent VALIDATE of planner commit `bdce3be88bb026b9ecf2d7edbaee1c4dc40b3aef`,
whose source parent is `312544a`. Reviewer: Codex. No implementation, production mutation,
subscription, native permission, real push/email, DNS configuration or key generation performed.
All five runtime SPARC documents, README, four runtime OpenSpec documents and actual source seams
were read. The frozen design-stage specification/report were not changed or reused as runtime approval.

## Summary

**Verdict: NEEDS WORK — one blocking configuration-policy finding (RV-PWAR-01).** Four stories,
ten acceptance criteria and ten named scenarios are testable. No Testable/Completeness/Traceability
floor is zero. Weighted base average is 85.75/100; this average does not override the blocker.
Implement only after the author corrects RV-PWAR-01 and the revised plan is independently revalidated.
No missing physical device, real VAPID key or sender domain is counted as a code-validation blocker.

The proposed product behavior meets the remaining intent: recognizable anonymous install, optional
lunch/dinner times and zone selected upfront, fresh remaining-photo information and meal question
inside the application, neutral OS invitation, and a real sender implementation tested locally while
live delivery is disabled. Lifetime Free 10, current entitlement and new-registration email proof stay
authoritative. The new panel's show_remaining option does not hide the existing Free indicator.

## Findings and required correction

### RV-PWAR-01 — BLOCKER: environment currently defines trusted endpoint hosts

Evidence: `03_architecture.md` → Security Architecture says “live requires configured finite exact
ASCII host allowlist, empty by default”, “code config uses explicit observed hosts”, and names
`N4_PUSH_ALLOWED_HOSTS`; FR6 similarly requires an “endpoint host allowlist”. Neither document
defines a finite code-owned recognized-host universe or forbids environment values from expanding it.
The refinement SSRF row likewise says “finite host config”. Finite/exact/ASCII/public DNS and TLS
verification constrain requests but still allow arbitrary operator-supplied public HTTPS destinations.

This violates the applicable `honest-configuration.md` CFG-I8 rule: “Environment variables may
select a code-owned variant; they must not define the allowlist.” The rule also explicitly applies to
routing and external output; a host being public does not establish that it is an approved Push Service.
This is a plan contract gap affecting FR6, NFR2 and AC9, not evidence that a running sender is vulnerable.

Required author correction:

1. Define a finite, versioned recognized-provider/exact-host universe owned by code, with primary
   provider evidence for each supported host. Environment may choose only a nonempty subset/variant
   of that universe for live mode. Unknown hosts remain unsupported until a reviewed code change;
   no wildcard suffix expansion, arbitrary env-added hostname or fixture/live bypass.
2. Carry that boundary consistently through specification, endpoint registration/send algorithm,
   architecture config, refinement and OpenSpec. The existing variable name can remain if every
   entry is validated against the code-owned universe. Absent, empty, misspelled, unmapped and
   unavailable policy states refuse live startup/capability, preserving disabled=zero-egress.
3. Add a named AC9 negative control: a valid public HTTPS hostname absent from the code-owned
   universe is rejected even when environment lists it, with zero outbound requests. Include a
   recognized exact-host positive control and DNS/private/redirect controls separately.

Do not add real credentials or contact a browser-vendor endpoint to resolve this finding.

### RV-PWAR-02 — nonblocking clarification: name category cooldown in every contract

README and OpenSpec explicitly say 20 hours **per category**, and PwaSchedule.last_admitted_at
is category-scoped. FR5/AC5 and ScheduleAndClaim step5 shorten this to “cooldown20ч” / last_admitted_at.
Use the full scope when correcting the plan: 20h per installation+category; two distinct admissions
per installation+UTC day. Otherwise an implementer may suppress dinner after lunch. The explicit
README/model resolves current interpretation; this is not a second blocker. Preserve original
admitted_at on retry so the same event never counts twice or migrates its admission day.

### RV-PWAR-03 — integration constraint: caller-held locks require actual caller work

The plan correctly makes global budget lock first and reserves one identity integrator. This is future
work, not current source behavior: completeRegistration locks sessions ordered by cookie-token hash,
then creates an account before central link; email login already locks the target account before
central link; Telegram browser adds a challenge advisory/row lock before finishTelegramLogin.
R3 must inspect/refactor those callers as needed before claiming the new exact account/session UUID
ordering. A hook added only inside linkSessionToAccount cannot retroactively reorder held locks.
The current global advisory lock serializes these identity paths; no present deadlock is asserted.

Reserve the actual email store and both Telegram login callers for R3 if the exact-order contract
needs their edits. R0 must freeze the final email-integrated source and migration number (021 is the
coordinator's reservation, subject to final migration-index check). These are already explicit source
reconciliation/integration gates, not missing owner permission or a reason to block public-shell work
after corrected VALIDATE. Keep the global lock first; never introduce network I/O under it.

## Weighted rubric

Formula from requirements-validator: INVEST 50 + SMART 30 + Quality 20. Numbers in each vector
follow the rubric's order. INVEST = Independent/Negotiable/Valuable/Estimable/Small/Testable;
SMART = Specific/Measurable/Achievable/Relevant/Time-bound; Quality = Traceability/Completeness.
Security and growth bonuses are outside the 100-point base and shown separately, without silently
changing weights or using their average to clear RV-PWAR-01.

| Story | AC scored | INVEST vector /50 | SMART vector /30 | Quality /20 | Base /100 | Security | Growth | Adjusted points | Status |
|---|---|---|---|---|---|---|---|---|---|
| US-PWAR-1 anonymous installation | AC1, AC8 | 8/8/10/8/8/8 = 50 | 6/8/6/5/0 = 25 | 10/10 = 20 | 95 | +5 | +5 | 105 | READY within blocked feature |
| US-PWAR-2 explicit reminder choices | AC2, AC3, AC5 | 0/8/10/8/0/8 = 34 | 6/8/6/5/5 = 30 | 10/10 = 20 | 84 | +5 | +5 | 94 | READY within blocked feature |
| US-PWAR-3 shared-device privacy | AC3, AC4, AC7, AC8, AC9 | 0/8/10/8/0/8 = 34 | 6/8/6/5/5 = 30 | 10/10 = 20 | 84 | +5 | +5 | 94 | BLOCKED by RV-PWAR-01 on AC9 |
| US-PWAR-4 bounded delivery and cleanup | AC5, AC6, AC9, AC10 | 0/8/10/4/0/8 = 30 | 6/8/6/5/5 = 30 | 10/10 = 20 | 80 | +5 | +5 | 90 | BLOCKED by RV-PWAR-01 on FR6/AC9 |

Adjusted points may exceed 100 because the skill explicitly puts bonuses outside the base.
Base average 85.75, adjusted average 95.75; blocked stories remain blocked regardless of either.
Dependencies cost Independent=0 for stories2–4 because the dispatch table requires shared API/auth/
sender contracts first; separate unit ownership does not erase those dependencies. Small=0 for
stories2–4 records that their several implementation units have no demonstrated one/two-sprint
capacity; it does not assert an invented duration. This criterion is not a blocking floor.
Sender Estimable=4 reflects R0's outstanding pinned-dependency/policy freeze. Story1 Time-bound=0:
its install AC gives an action boundary but no response duration, which is not an untestability veto.
Other stories have explicit mount/admission/commit ordering, 15min expiry, 10s deadline or retention
windows. Strict safety constraints do not make the user-facing choices non-negotiable.

Security +5 is earned for specific boundaries already written, not a claim every boundary is correct:
strict schemas/origin, cookie actor/install proof, ownership404, encryption/key scope, generation,
bounded retries and cache denial. The missing code-owned universe still blocks. Growth +5 applies
because the existing discovery brief has seven seed IDs and every one is carried/rejected in the
root Specification; the actual growth checker passed. No new growth campaign is required here.

## Acceptance evidence for the blocking floor

These are actual quotes from `01_specification.md` → Acceptance Criteria, not implementation results.
They support nonzero Testable and Completeness for the AC sets above; each set includes happy paths,
refusals and boundaries/races. Traceability=10 keys on the complete table in the next section.

| Criterion | Quoted acceptance text |
|---|---|
| AC-pwa-reminders-runtime-1 | “Then показана честная инструкция/реальный prompt, иконка проверяема и анонимный путь доступен; нажатие CTA не доказывает установленность и не создаёт аккаунт.” |
| AC-pwa-reminders-runtime-2 | “Then permission не запрашивается на mount, denied/disabled не дают enabled, granted требует подтверждённой сервером текущей привязки и выбранных настроек.” |
| AC-pwa-reminders-runtime-3 | “Then показан свежий допустимый остаток/неизвестно и локальный вопрос; OS payload/copy не содержат бюджета/здоровья/личности, квота и тарифы не меняются и при нуле нет free обещания.” |
| AC-pwa-reminders-runtime-4 | “Then возможен только текущий generation; чужая мутация404, старые queued отменены, secret стёрт; старый допуск может завершить только нейтральный push, его клик не показывает A пользователю B.” |
| AC-pwa-reminders-runtime-5 | “Then выполняются правила DST, актуальная версия, dedup вне версии/поколения, cooldown20ч, максимум2/UTC-день, поздний catch-up отсутствует; день дневника не меняется.” |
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

## Generated BDD refinements — required future tests

The ten canonical scenario names remain those above. The following independent expansions name
positive/error/edge/security cases without pretending any test file or execution exists.

```gherkin
Scenario: Anonymous install is optional in each observed context
  Given an anonymous Safari tab, Home Screen window, Android browser or Telegram WebView
  When the visitor opens installation guidance
  Then only the actual available prompt or browser instruction is offered
  And continuing capture needs neither email nor notification permission

Scenario: Unsupported and failed-install paths preserve access
  Given no beforeinstallprompt event, an unsupported WebView or a dismissed browser prompt
  When installation is selected or dismissed
  Then no installed=true assertion or account is created
  And the normal application remains usable

Scenario: Public shell cannot resurrect private responses
  Given A visited private HTML, API, auth, photos and RSC responses
  When A logs out, B opens the app offline and the worker updates
  Then CacheStorage and IndexedDB contain only the exact public build allowlist
  And private deny precedes cache lookup and write even for an injected stale cache entry
  And navigation receives a neutral offline page

Scenario: Explicit selected reminder succeeds with synthetic APIs
  Given current matching cookies, available test capability and confirmed lunch time and IANA zone
  When the direct enable gesture receives stubbed granted permission
  Then the server commits the current generation and chosen settings
  And permission is never requested on mount or after a network await

Scenario: Denial, disabled capability and failed persistence stay off
  Given default, denied, unsupported, disabled or API failure in separate examples
  When the user opens settings or an opt-in fails
  Then enabled is false and no server job or implicit category is created
  And a newly created local subscription is unsubscribed best effort after persistence failure

Scenario: Fresh remaining count and meal question require current identity
  Given remaining 3, null, 0 or current Pro in separate auth/me fixtures
  When a reminder opens the fixed entry and auth/me succeeds or fails
  Then prior content is cleared before a fresh no-store fetch
  And only current entitlement and opted-in show_remaining are displayed
  And failure shows retry or unknown without old count or a free-analysis promise

Scenario: Auth bypass and cross-tenant endpoint theft are refused
  Given missing cookies, a fabricated UUID, or B's session paired with A's install proof
  When bootstrap, opt-in, preferences or disable is attempted
  Then the actor boundary returns 401 or foreign-resource 404 before writes
  And endpoint collision returns a generic 409 without moving the endpoint or revealing its owner

Scenario: Injection and forged origin cannot reach storage or network
  Given cross-site Origin, extra owner fields, SQL or HTML strings, oversized JSON or malicious URL
  When the PWA route is invoked
  Then the limiter runs before parsing and the relevant boundary refuses before writes
  And provider input is never executable copy, arbitrary headers or a click URL
  And logs contain no submitted endpoint, key, cookie or raw error message

Scenario: Mutation brute force and stale replay remain bounded
  Given five installation mutations or twenty IP mutations consumed within one minute
  When another malformed request arrives
  Then 429 precedes parsing with no receipt write
  And a same-key replay after identity generation changes returns 409 without old state

Scenario: Logout, confirm, Telegram, withdraw and erasure serialize admission
  Given a leased dispatch held at a real PostgreSQL barrier in each identity-path example
  When revocation commits first
  Then resumed admission produces zero network calls and the old ciphertext is absent
  When admission commits first in the opposite ordering
  Then at most that admitted neutral request can finish and no OS retraction is promised
  And clicking cannot show the previous identity to the current user

Scenario: Category schedules handle DST, editing and duplicate workers
  Given lunch and dinner, gap/fold fixtures, quiet/pause, travel and two concurrent workers
  When each occurrence becomes due or is older than fifteen minutes
  Then the selected zone and current version determine future occurrences without catch-up
  And a category/local-date is admitted once across versions and generations
  And category cooldown is twenty hours and installation cap is two per UTC day

Scenario: Real request builder is bounded without a provider call
  Given synthetic keys, local TLS transport and each explicit fixture status
  When real encrypted request generation and the sender execute
  Then aes128gcm, VAPID, TTL and fixed payload are verified on the fixture
  And only explicit 429 or proven zero-byte failures retry up to three attempts before expiry
  And reset, timeout, 5xx and crash after admission become terminal delivery_unknown
  And disabled makes zero requests, 401/403 stops live sends and 404/410 retires the binding

Scenario: Code-owned endpoint policy rejects arbitrary public destinations
  Given a public HTTPS hostname outside the versioned universe even when environment lists it
  When live config, endpoint registration or sender validation runs
  Then live refuses and network request count remains zero
  And a recognized exact-host control passes policy without contacting its real service
  And private, mixed, mapped, rebinding and redirect fixtures separately prove DNS pinning

Scenario: Hostile notification click cannot focus old identity as success
  Given external, javascript and protocol-relative payload fields or an open stale window B
  When the neutral notification is clicked
  Then only APP_ORIGIN/?reminder=1 is navigated before focus or opened as fallback
  And expired or malformed events reveal nothing
  And current auth/me precedes question or remaining-photo UI

Scenario: Cleanup and kill-worker rollback remain bounded and accessible
  Given null expiry, ninety idle days, thirty-day tombstones, day-old receipts and erasure
  When clock-driven cleanup or rollback runs
  Then secrets and retained state meet their deadlines and erasure does not wait thirty days
  And disabled accumulates no due backlog and the same sw.js URL retires own caches
  And keyboard, labels, focus and 44px main targets work at 320, 375 and 1280 pixels
```

These expansions supply happy paths, errors and edges for every story. The four mandatory applicable
security classes are explicitly named: authentication bypass, injection, cross-tenant access and rate
limiting. PWA does not add an authentication endpoint; existing login rates still need regression checks.

## Actual source audit and feasibility

| Opened source | Observed fact; consequence for implementation |
|---|---|
| web manifest, layout, middleware, next.config | Existing standalone/root/PNG192+512; per-request headers/nonce make HTML/RSC unsuitable as public shell. Scope worker-src and exclusions are still future edits; static allowlist and offline page are feasible. Fetch cannot expose Set-Cookie to SW JS: assert absence at the static server boundary as well as browser storage behavior. |
| web auth/auth-lifecycle.ts | Local event and optional BroadcastChannel contain no actor/token; reusable invalidation seam. Focus/message alone remains insufficient auth evidence. |
| API auth-email.ts and central link-session-to-account.ts | Logout changes account_id while keeping the cookie. Central link updates session, budget and private ownership in the caller transaction. Revoke before this update; cookie presence cannot prove identity. |
| API email/store.ts and email/routes.ts | New account creation occurs only in completeRegistration after valid email token/session proof; mailer unavailable prevents issuance. Central link is reachable after proof; PWA must not bypass or alter it. See RV-PWAR-03 for actual lock details. |
| API auth-telegram.ts and auth-telegram-browser.ts | Both reach finishTelegramLogin and central link; browser challenge/replay validation remains before linking. One shared hook covers their final identity mutation, with caller-order audit and rollback tests required. |
| API account-delete.ts; recognizer consent/erasure-job.ts | Budget lock precedes account lock. Account deletion closes cards/status then erasure later detaches sessions. Snapshot-based PWA revoke/delete is necessary to include previously logged-out installations; recognizer must never decrypt/send. |
| DB free-trial.ts and scan-quota.ts | FREE_TRIAL_LIMIT=10 and advisory(740017,1), canonical merging/partial history and atomic quota decisions are real. Sender may read no diary and debit/reset no scan budget. auth/me is the proper current Free/tier seam. |
| API server.ts, bootstrap.ts, rate-limit.ts, email routes | Existing onRequest limiter precedes parse; email privacy precedes it and errors omit raw paths/bodies. New PWA privacy/boundary/mutation limiter must be wired by R6, with timer/shutdown cleanup and no secret in web/recognizer. |
| Existing partner notification modules and schema/migration index | Separate financial/Telegram channel is not a WebPush sender. Proposed tables/module are new; only additive migration after final index freeze, no seventh service or external request in QA. |

The global-first design, strict cookie actor/install proof, generation revocation, encrypted tuple and
API-only key scope are implementable. Public deny before lookup/write and fixed navigate-before-focus
address the sensitive SW edges. The at-most-once admission preference is explicit: a crash can lose a
neutral reminder; sending is never reclaimed, and provider/OS retraction is not promised. Retention,
receipt/row caps, lease fences, retry limits and no-catch-up have observable test boundaries. No private
diary dependency or silent default category is needed to show the in-app meal question.

## Current primary-source verification

Opened independently on 2026-12-09; this proves documented capability, not a device result or reachability.

- Apple documents Home Screen Web Push with direct interaction on iOS/iPadOS16.4+ and visible
  notifications. [WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)
- Safari26 gives the user an Open as Web App choice, so clicking install cannot establish a standalone
  context. [Safari26 release article](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/)
- subscribe uses a secure context, userVisibleOnly and applicationServerKey; native API stubs do not
  establish an actual vendor subscription. [MDN PushManager.subscribe](https://developer.mozilla.org/en-US/docs/Web/API/PushManager/subscribe)
- Tagged web-push3.6.7 exposes request generation separate from network send. That supports the
  constrained Node transport design; published package integrity/audit/pin is still R0 work.
  [Tagged source](https://raw.githubusercontent.com/web-push-libs/web-push/v3.6.7/src/web-push-lib.js)

No external article is copied above as a long quotation; provider host authorization is deliberately
not inferred from general API documentation or a suffix. Physical iPhone install/icon/permission,
actual endpoint acceptance and OS delivery remain unmeasured A1 activation checks. Feature detection,
best-effort local unsubscribe, unknown browser expiry and distinct Safari/Home Screen storage are
honestly bounded in the plan.

## Dispatch gate and mechanical checks

R0 must close RV-PWAR-01, freeze the corrected plan/hash and latest email-integrated base, audit/pin
the dependency, and reserve migration021 with the coordinator. R1/R2 then have independently owned
files and can run concurrently; R3 owns identity callers; R4/R5 follow frozen state/interfaces;
R6 alone wires shared auth/settings/server/config/compose/lockfile; R7 reviews final integrated code.
No implementation dispatch is accepted from this report's current verdict. Each future worker needs
its own fresh regular terminal receipt; narrative status cannot substitute it.

Executed mechanical evidence: OpenSpec strict noninteractive runtime validation passed; dz static
skills verification passed with four registrable project skills; root growth trace passed all seven
seed requirements. The immutable p-replicator1.13.2 feature-only regular-copy view checks
traceability, exact report revision and the ten AC→scenario rows; command outputs and SHA manifests
are in the private validation evidence directory. git whitespace checks passed. These checks validate
document contracts, not correctness of the sender/SW/DB implementation. An initial dz invocation used
unsupported --project and was corrected to --dir; no successful result is attributed to that failure.

No product tests, build, DB concurrency, cache inspection, encryption fixture, native permission or
real provider call was executed for this report-only validation. Those remain R1–R7/A1 as named.
