# Requirements Testability Analysis — requested OS meal and quota intent
Spec revision: sha256:f6afee6923f5d46c2cbef5c28bb6d7c81a6270e9b44ed34d156e4b840e28c5f6

Date: 2026-12-09. Independent Codex intent validation of author commit
`c0895cf0af897f1dd7615f6eee740d74b8367834`, exact local cherry-pick `c0c826f`, after validator
commit `7a9b3e86c7719c5d2cb16ed3b59838173941a7f6`. The five SPARC roles, README, new
cjm-runtime-handoff and runtime OpenSpec were read together with actual budget/tier/pool helpers.
Product source in this worktree remains `312544a`; selected later source was inspected using
`git show 6f8aca9`, not merged. Actual latest reviewed main is an R0 freeze gate, not inferred from
historical ede56e05/009051d or dependency checkpoint03a3794/6f8aca9.

## Verdict and scope

**READY for implementation subject to the stated R0 source/dependency freeze; zero blocking
requirements findings.** Four stories and ten AC have no Testable/Completeness/Traceability zero.
Weighted base average85.75/100 does not establish runtime correctness or replace implementation
review. R1–R7, production deployment and A1 actual permission/provider/device evidence are separate.
No code, secrets, database, DNS configuration, messages, permission, provider request or deployment
was changed/performed by this requirements-only validation.

The original request explicitly calls for meal questions and remaining Free photos in OS push.
The earlier generic-only OS restriction was imposed in the runtime plan, not requested by the user.
This revision restores the requested behavior: selected lunch/dinner question in OS and a factual
optional Free snapshot after visible default-off opt-in and truthful preview. No confirmation to
restore the already requested function is needed. Native permission and each end user's choices
remain real actions, not inferred authorization from the owner's development request.

Historical reports are preserved, not regraded against this new intent:

- initial-validation-report.md remains SHA-256
  `4583ff469849ee18c3eebfe4bbcad6c7c67325c5d02b240cf9f5ecc3ea737e03`, initial NEEDS WORK.
- prior-intent-validation-report.md is the byte-identical prior READY report from7a9b3e8,
  SHA-256 `f85444bfefd75bffa3fc273531cff4ed1508007a76a86ad398148f896ba20c35`, scoped to old
  spec a07971bd08cd7e7018ef220f551c772e5d32736d11b7240c232fb5b936a7ae63.
- Frozen design specification/validation are also unchanged. Their READY and the prior runtime
  READY do not by themselves authorize changed payload/copy or prove complete original intent.

## Intent conformance and genuine implementation constraints

| Boundary | Current normative evidence | Assessment |
|---|---|---|
| OS meal question | FR3, 02 formatter, AC3/AC7, CJM steps4/7 and OpenSpec specify lunch/dinner questions in OS | Directly satisfies requested questions; category is selected, never inferred from diary. |
| Optional actual remainder | show_remaining defaultfalse, visible checkbox and actual fresh auth/me preview before enable; payload integer0..10 only from authorized canonical Free snapshot | No unmarked demo3/10, implicit checkbox or extra quota-only campaign. Ordinary in-app Free indicator unchanged. |
| Unknown/paid/exhausted | Pro, nullable/partial-unknown, missing/mismatched refs omit number; inactive/reset binding blocks admission; proven0 has exhausted wording | No invented10, daily refill, Free upsell for Pro or free-analysis promise at0. |
| Quota purity | Admission reads existing canonical refs/row and subscription predicate; explicit prohibition on ensureTrialBudget/allocation/merge/reset/debit/diary reads | Feasible with current schema and pure trialView; adding a sender must never create budget solely to produce a number. |
| Snapshot and races | Fixed scheduled_at+15min expiry, as-of-preparation helper, read again on allowed retry, fresh auth/me after click | Does not promise live OS count or OS retraction. Revoke-first0network; admit-first can finish one bounded previously consented meal/count payload. |
| Typed payload | Closed v/event_id/expires_at/category and optional integer count, ≤512UTF8bytes; SW code-owned Russian copy | Extra strings, title/body/HTML/URL/actions/actor/health/provider text rejected. Category and quota are service-selected question/snapshot, not evidence about eating. |

### RV-PWAR-05 — required implementation discipline, not an existing sender defect

02 AdmitAndSend already requires its snapshot read inside the admission transaction under current
locks, as one consistent query, and a fresh DB clock after lock waits. Implement this literally:
**all snapshot/actor/budget/subscription reads must use the SAME DbClient returned by the existing
withTransaction callback**. Do not pass the pool, borrow another client, call HTTP auth/me, or start
another transaction while holding the global budget lock. This is the meaning of the existing
transaction boundary, now made explicit for R2/R4/R7; it does not require broadening feature scope.

Actual sources at6f8aca9 support the boundary and reveal the traps:

- `packages/db/src/free-trial.ts`: trialView is pure; FREE_TRIAL_LIMIT=10. Complete history yields
  max(0,10-used); partial history yields proven0 when used≥10 and otherwise null. Validate source
  values and accept only integer remaining0..10. ensureTrialBudget allocates/updates/merges refs
  and budgets, so it is forbidden in sender. Missing canonical rows/refs stay missing.
- `subscription-access.ts`: canonical paid predicate includes active **and canceled** subscriptions
  while current_period_end is later than the snapshot time. `hasActiveSubscription` accepts a
  DbClient, but `quotaLimitsForSession(pool,...)` is pool-based and unsuitable for admission.
  `resolveTier` also accepts pool or client: a permissive type is not proof of correct call-site use.
- The current helpers use SQL now(), which is transaction-start time. Reusing them verbatim after
  a lock wait would not satisfy 02's explicitly post-lock clock. Capture one clock_timestamp after
  locks on that same client and use its value consistently for entitlement, expiry, snapshot_at,
  first-admission UTC date and cooldown. Keep retries' original admitted_at/day/cooldown immutable.
  A single query/CTE with the captured timestamp and canonical predicate is feasible; do not infer
  paid state from account.tier or assume independently queried pool state is the same snapshot.
- `packages/db/src/pool.ts` holds one checked-out connection through work(client)/commit/release.
  With a small saturated pool, another claim may occupy the remaining connection waiting for the
  global lock; a nested pool query by the lock holder can then starve progress. Require a real
  PostgreSQL small-pool/barrier test proving admission progresses without a second borrowed client,
  alongside the actual same-client code review/guard. A mocked query count cannot prove this.

Node-postgres documents per-client transactions; PostgreSQL distinguishes transaction-start now()
from wall-clock clock_timestamp(). These support the interpretation above, not evidence the future
sender passed it. [node-postgres transactions](https://node-postgres.com/features/transactions),
[PostgreSQL16 date/time](https://www.postgresql.org/docs/16/functions-datetime.html)

### Races, consent and freshness to retain in R3/R4/R7

Account actor uses non-null account canonical budget ref only when it agrees with the current
session ref; anonymous actor uses its existing session ref. A safely resolved actor with missing/
invalid/unknown budget can receive the chosen question without a number. An unavailable authority
or failed transaction cannot establish actor/admission and must not emit a cached prior payload.
Active/canceled paid period omits count even when an old trial budget remains. Check inactive
session_reset_required recovery as a failed binding, not a fresh anonymous actor.

On an explicit permitted retry, revalidate current generation/version, category choice, consent,
entitlement and canonical remaining before preparing a replacement payload. Stale preference version
may cancel the job under the existing policy; it cannot justify reusing an old consented count.
Unknown delivery is terminal; no retry of ambiguous sending. Refreshing a snapshot never refreshes
scheduled_at+15min, counts a second admission, changes the original admission day or restarts its
20h category cooldown. Another scan/payment after commit may still change reality before OS display.

R3 retains the full actual email proof/token/issuing+consumer session/Telegram challenge/replay/
erasure caller audit, creation exception and no-network-under-lock rule. Money writers do not take
the global budget lock. Their account FOR NO KEY UPDATE and cross-partner notification FK KEY SHARE
interaction requires the explicit both-order A/B PWA/link/erase versus payment B→notification A
barrier in03/04. Preserve write/status/consent exclusion and appropriate true-delete/key locks;
do not blindly weaken locks or add budget locking to money as a shortcut. No current deadlock is
asserted or reproduced by this document review.

Prior findings retained/closed at requirements level: RV01 finite three-host code universe and env
subset-only/AC9-N1/P1/DNS pin; RV02 immutable category/day/admission accounting; RV03 actual caller
and money/FK contract; RV04 corrected FCM wording (host-only does not exclude same-host /preprod).
Apple exact host remains a narrower reviewed subset of an official namespace, with A1 compatibility
unconfirmed. No missing key/device is promoted into a blocker on local implementation/test planning.

## Weighted rubric

INVEST50 + SMART30 + Quality20; security+5 and root growth-trace+5 remain outside the100-point base.
INVEST order: Independent/Negotiable/Valuable/Estimable/Small/Testable. SMART order:
Specific/Measurable/Achievable/Relevant/Time-bound. Quality: Traceability/Completeness.

| Story | Current AC scored | INVEST /50 | SMART /30 | Quality /20 | Base /100 | Security | Growth | Adjusted points | Status |
|---|---|---|---|---|---|---|---|---|---|
| US-PWAR-1 anonymous install | AC1, AC8 | 8/8/10/8/8/8 = 50 | 6/8/6/5/0 = 25 | 10/10 = 20 | 95 | +5 | +5 | 105 | READY |
| US-PWAR-2 selected reminders | AC2, AC3, AC5 | 0/8/10/8/0/8 = 34 | 6/8/6/5/5 = 30 | 10/10 = 20 | 84 | +5 | +5 | 94 | READY |
| US-PWAR-3 explicit OS visibility and shared-device boundary | AC3, AC4, AC7, AC8, AC9 | 0/8/10/8/0/8 = 34 | 6/8/6/5/5 = 30 | 10/10 = 20 | 84 | +5 | +5 | 94 | READY |
| US-PWAR-4 bounded sender/cleanup | AC5, AC6, AC9, AC10 | 0/8/10/4/0/8 = 30 | 6/8/6/5/5 = 30 | 10/10 = 20 | 80 | +5 | +5 | 90 | READY |

Base average85.75, adjusted95.75; adjusted points may exceed100 because the two skill bonuses are
outside the base. No average can override a zero floor/blocker. Dependencies still cost Independent=0
for stories2–4; several units have no supplied sprint-capacity proof, so Small=0 rather than invented
duration. Sender Estimable=4 reflects R0 source/dependency/admission integration uncertainty. Story1
has event conditions but no response duration, hence Time-bound=0 without a testability veto. Other
stories have explicit order/15min/10s/retention bounds. Security is specific and present, with new
quota consent/payload/read-only boundaries; root growth seeds remain seven traced obligations.

## Acceptance evidence for the blocking floor

These are actual quotes from current01_specification.md → Acceptance Criteria, not implementation
results. They support Testable8/Completeness10 for the associated story sets; each has happy path,
errors and boundaries. Traceability10 is bound to the complete current Criterion scenarios table.

| Criterion | Quoted current acceptance text |
|---|---|
| AC-pwa-reminders-runtime-1 | “Then показана честная инструкция/реальный prompt, иконка проверяема и анонимный путь доступен; нажатие CTA не доказывает установленность и не создаёт аккаунт.” |
| AC-pwa-reminders-runtime-2 | “Then permission не запрашивается на mount, denied/disabled не дают enabled, granted требует подтверждённой сервером текущей привязки и выбранных настроек.” |
| AC-pwa-reminders-runtime-3 | “Then OS задаёт выбранный вопрос; число есть только при show_remaining=true+достоверном Free snapshot из read-only canonical budget, неизвестное/Pro число опущено;0не обещает free анализ. Preview использует реальное свежее число либо без числа, явно объясняет snapshot и OS видимость; нет native prompt на preview. Health/identity/provider text никогда не payload; sender не вызывает ensureTrialBudget/не пишет quota. На клике auth/me даёт новое число; обычный Free индикатор сохранён.” |
| AC-pwa-reminders-runtime-4 | “Then возможен только текущий generation; чужая мутация404, старые queued отменены, secret стёрт; revoked-first даёт0network. Допуск-first может завершить ранее разрешённый meal+optional quota snapshot в пределах15мин, без health/identity; это явно объяснённая граница consent. Клик всегда проверяет текущую личность и не показывает данные A пользователю B.” |
| AC-pwa-reminders-runtime-5 | “Then выполняются правила DST, актуальная версия, dedup вне версии/поколения,20h cooldown per installation+category и2 distinct admissions per installation+UTC-day; retry сохраняет original admitted_at/его день, не добавляет второй admission. Нет catch-up; день дневника не меняется.” |
| AC-pwa-reminders-runtime-6 | “Then disabled даёт0 запросов, live-invalid отказывает при старте, retry ограничен условиями, expired subscription очищена и ambiguous sending не переотправляется; accepted≠delivered.” |
| AC-pwa-reminders-runtime-7 | “Then только валидный closed payload category/optional0..10 строит code-owned meal/quantity text; произвольные поля/типы/строки/URL/actions reject, stale скрыт. Цель только APP_ORIGIN/?reminder=1, focus не доказывает личность; UI очищается и no-store auth/me предшествует текущему вопросу/остатку.” |
| AC-pwa-reminders-runtime-8 | “Then ни один private response/URL/токен не записан; только точный public allowlist и нейтральный offline fallback, private deny действует до чтения/записи; update не обслуживает старый shell A.” |
| AC-pwa-reminders-runtime-9 | “Then rate до parse, origin/actor/ownership до записи, лишние поля/URL отклонены, idempotency не раскрывает другой generation, endpoint не переезжает между чужими установками и сетевой вызов не достигает localhost/private IP/redirect; логи не содержат секретов.” |
| AC-pwa-reminders-runtime-10 | “Then secrets/tombstones очищены по срокам, erasure не ждёт30д, disabled не копит due, rollback оставляет kill worker и public caches очищаются; есть labels/focus/44px и честный fallback.” |

## Criterion scenarios

| Criterion | Scenario |
|---|---|
| AC-pwa-reminders-runtime-1 | SC-PWAR-1 Install without registration |
| AC-pwa-reminders-runtime-2 | SC-PWAR-2 Optional permission and explicit choices |
| AC-pwa-reminders-runtime-3 | SC-PWAR-3 Meal push with explicitly selected quota snapshot |
| AC-pwa-reminders-runtime-4 | SC-PWAR-4 Shared device and atomic identity revocation |
| AC-pwa-reminders-runtime-5 | SC-PWAR-5 DST, quiet, edit and duplicate worker |
| AC-pwa-reminders-runtime-6 | SC-PWAR-6 Sender and bounded failures |
| AC-pwa-reminders-runtime-7 | SC-PWAR-7 Fixed notification click and fresh auth |
| AC-pwa-reminders-runtime-8 | SC-PWAR-8 No private cache across users |
| AC-pwa-reminders-runtime-9 | SC-PWAR-9 Malformed, forged and repeated mutations |
| AC-pwa-reminders-runtime-10 | SC-PWAR-10 Cleanup, rollback and accessible fallback |

## Generated BDD refinements — future implementation evidence

Canonical scenarios above remain unchanged except the intentional SC3 intent update. Required
Given→When→Then expansions follow, including every applicable mandatory security class.

| Story / case | Named scenario with observable Given→When→Then |
|---|---|
| US1 happy | Anonymous context install: given no account in Safari/Home Screen/Android/WebView, when install selected, then actual guidance/event only and anonymous continuation, no account/permission creation. |
| US1 errors/edge | Dismissed/unsupported install and A/B offline/update: given absent event or private seeded cache entries, when dismissed/offline/updating, then no installed assertion, private deny before lookup/write, neutral fallback and normal capture available. |
| US2 happy | Explicit meal and quota choices: given default-off categories and checkbox, when chosen times/zone/quiet confirmed and direct enable stub grants permission/server commit, then only current chosen settings become enabled. |
| US2 errors | Denied/default/unsupported/disabled/save failure: when mount/preview/save failure occurs, then native counter0 except direct gesture, no enabled state, failed new browser subscription unsubscribed best effort. |
| US2/3 preview | Truthful OS preview: given selected lunch/dinner and off/on with actual Free3/null/0/Pro/reset/error, when preview updates, then exact shared formatter question and number only when selected+known, no demo10, explicit snapshot/lock-screen helper, no native call and ordinary Free indicator remains. |
| US3 happy/boundaries | Actual encrypted meal/count payload: given valid canonical Free and show_remaining on/off, when local encrypted request generated, then exactly chosen question and allowed integer0/1/2/4/5/10 Russian forms or omission, no health/identity/arbitrary text, ≤512UTF8 typed payload. |
| US3 read-only error | Missing/mismatched canonical references: given safely resolved active actor and absent/partial/malformed budget, when admitted, then question without count and budget/ref/charge/receipt bytes remain unchanged; no ensureTrialBudget allocation/merge/debit/reset. |
| US3 snapshot race | Charge/payment before versus after admission: given real DB barriers, when mutation commits before snapshot then new value/Pro omission; when after then bounded as-of snapshot allowed, fresh click reads current value and no live-count promise. |
| US3 revoke race | Both admission/revoke orders: given A and leased/sending jobs, when logout/loginB/confirm/Telegram/erase/withdraw races, then revoke-first0calls; admit-first at most its previously consented snapshot within fixed expiry; click never treats A payload as B identity. |
| US3 auth bypass | Forged/missing install/session cookie or known UUID: when current mutation/read requested, then401/foreign404 before writes and no endpoint-owner disclosure. |
| US3 cross-tenant/replay | B claims A endpoint or old generation receipt: when saving/replaying, then generic409/no transfer/no old response and no inherited quota consent. |
| US3 injection | SQL/HTML/title/body/URL/actions/extra or duplicate JSON keys, invalid category/count/version/date: when schema/payload parsed, then refusal before write/send/display and no provider/client text rendering or secret/quota logs. |
| US3 rate | Five install/twenty IP mutations consumed within minute: when next malformed body sent, then429 before parse/receipt; existing authentication rates unchanged. |
| US3 click/cache | Hostile URL, expired event, stale B window and private RSC/API/photo responses: when click/offline/update occurs, then fixed navigate-before-focus, fresh no-store auth/me, public-only cache and cleared old identity/count. |
| US4 happy | Real webpush builder/local TLS: given synthetic keys/injected test constructor, when documented2xx arrives, then VAPID/aes128gcm/TTL/count bytes inspectable only on local fixture; accepted not delivered. |
| US4 errors | Disabled/live-invalid/unknown env-listed public host/recognized pure control/private DNS/redirect: when config/policy/transport runs, then AC9-N1 zero DNS/HTTP, AC9-P1 pure pass no provider; known hostname never bypasses separate network guards. |
| US4 retry edge | Explicit429 across midnight and now-Pro/off choices: when allowed retry authorizes latest state, then refreshed/omitted count or stale-version cancel, same original admission day/cooldown/count and expiry; unknown/reset/5xx/crash terminal, never resend. |
| US4 scheduling/cleanup | DST gap/fold/travel/quiet/pause/edit/two workers and90d/30d/24h/erase: when due/cleanup/rollback runs, then selected future time, unique category/date,20h category/2UTC-day, no catch-up, immediate erasure, same-URL killSW and bounded state. |
| US3/4 transaction progress | Same-client small-pool/post-lock clock and cross-actor money/FK barriers: when actual concurrent statements interleave, then no extra pool borrow/starvation, post-lock entitlement/day, correct rollback/write exclusion and no deadlock/partial financial/identity state. |
| US1–4 accessible fallback | Given320/375/1280px/keyboard/offline/denied/unsupported, when navigating/saving, then labels/focus/44px targets, honest unavailable status and usable application. |

These refinements require real PostgreSQL barriers for shared resources, local encrypted transport
for outbound proof, built HTTPS browser/cache inspection and stubbed native APIs. They do not claim
those tests exist or ran. No OS permission/provider call is needed for local code acceptance; A1
is the separate controlled-device/native-delivery evidence gate.

## Dispatch, checks and limits

R0 freezes **actual latest reviewed main** after this intent validation and dependency compatibility
acceptance, reconciling historical auth sources and later recovery/proxy/dependency/build changes.
At inspected6f8aca9, build uses five ordered npm --prefix ... --workspaces=false calls, root dev
Fastify5.12.8 is explicit, and the PostCSS8.5.28 override exists. Root supplied web-push3.6.7 and
@types3.6.4 pin/audit/builder work; this validator did not execute or attest its clean compatibility
runs. Do not restore stale manifests or infer deploy success from root evidence pointers. Recheck
migration index:021 reserved PWA,022 payments; conflicts return to coordinator.

Then R1 public shell/R2 state can run in isolated files, R3 one-writer caller/identity/FK bridge,
R4 actual sender/read-only admission and R5 truthful choice/preview/shared formatter, R6 single
shared-file wiring, R7 independent code/conformance review. Every unit needs its own fresh regular
atomic substantive terminal receipt consumed before integration. Actual test coverage must point
to existing test files/titles; this requirements report supplies none as fictional runtime proof.

Executed for this report-only unit: immutable p-replicator1.13.2 scoped regular-copy view with
source SHA manifest passes --traceability/--report-revision/--criterion-scenarios,20 unique linked
claims,6algorithms and10AC→SC; strict noninteractive OpenSpec passes; dz static skills and root
growth trace pass; whitespace checks pass. Initial/prior reports and old design byte identities
are checked. Exact argv/status/output and later source hashes are in private intent-validation
checks.json/source-hashes.json/source-snapshots.json. These checks cover documents, not product.

No product test/build, DB barrier, payload formatter/encryption test, SW/cache inspection, real
native permission, subscription, push, email, DNS probe or device delivery was executed here.
No production state was inspected/changed by this unit. Current root release/compatibility reports
remain coordinator evidence, not this validator's measurements. Missing VAPID/data keyring/device
blocks live A1, not implementing locally testable real sender CODE. New-registration email proof,
mail disabled without sender domain, anonymous use/install and lifetime Free10 remain unchanged.
