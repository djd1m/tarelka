# Requirements Testability Analysis — bounded provider-auth amendment
Spec revision: sha256:ebb2521d3b1ebb95b5f7207cdb6122dbbe8d843d30f35afb076c2996cfbf9579

Date: 2026-12-09. Independent Codex validation from isolated frozen base
`063b02e` on branch review/pwa-provider-auth-20261209. Reviewed author amendments
`6a21eb5433e5f930ca6da60b376062f8c280165f` and `9a293bc`, provider-auth-amendment.md,
the exact changed SPARC/OpenSpec norms and prior intent validation. Root's uncommitted identity
preparation is excluded and was not inspected as accepted source. No source, schema, environment,
key, native permission, real provider/email, DNS configuration or production mutation performed.

## Verdict

**READY for the bounded provider-auth requirements amendment before R4. Zero blockers.**
The old global-stop response rule is superseded by terminal event failure plus revocation scoped
to the same installation's still-matching generation. Unrelated installations remain eligible.
Independently invalid local configuration still refuses all admissions. This accepts the stated
requirements, not a running sender, completed code review or delivery proof.

The prior intent READY report is preserved byte-for-byte as
[prior-provider-auth-validation-report.md](prior-provider-auth-validation-report.md), SHA-256
`5bbb8196e4cc81e90172ffe34b6123049aded36717fad8cf0a74b45e1f77cb71`.
It remains historical for f6afee69…; its generic intent/consent/cache/quota safeguards are retained,
but its old provider-auth handling cannot authorize R4. Earlier initial/prior-intent archives are
unchanged. All ten current AC/scenario blocks are byte-identical to frozen2654344; only the
NFR3 provider-auth rule changes in the specification. Current-hash traceability is checked below.

## Primary-source verification and decision

Independently opened RFC8292 on2026-12-09, including §4.2. A restricted subscription requires the
key associated at creation. Its invalid-authentication cases include a different signing public key;
401 can indicate absent authentication and403 invalid authentication. An endpoint-scoped403 therefore
does not establish a system-wide local key/configuration fault. This supports the bounded policy
change; it does not prove a particular user's endpoint, remote response or delivery.
[RFC8292 §4.2](https://www.rfc-editor.org/rfc/rfc8292.html#section-4.2)

The potential global denial follows from the earlier rule: a client can submit a syntactically valid
recognized-host endpoint restricted to a different VAPID key, and its response cannot authorize a
circuit affecting other installations. No live exploit or running sender vulnerability was reproduced.
The amended response policy is conservative: stop this event, retire only this matching binding and
require explicit re-opt-in; do not retry an auth failure or infer global invalidity from its body.

## Normative coherence

| Contract | Verified requirement |
|---|---|
| 01 NFR-pwa-reminders-runtime-3 | “401/403 завершают эту отправку как provider_auth и отзывают только совпадающее поколение этой установки; остальные установки продолжают работу.” Independent invalid local configuration is the only stated global admission refusal from this failure classification. |
| 02 AdmitAndSend step5 | failed(provider_auth) plus atomic revoke only this installation if generation matches; explicitly no retry/global circuit from endpoint response. Independent invalid local config disables admissions. |
| 02 steps3/6/7 | Existing generation/fence admission and completion checks, ambiguous-send nonreclaim and bounded retry remain. Auth response cannot overwrite a rebound generation; erased missing row is safe discard. |
| 04 provider-auth edge | Includes foreign-VAPID subscription, per-event failure/matching-generation revoke, others continue, no retry/global circuit/secret output. |
| 05 operational signal | Scoped DB transition replaces endpoint-driven global circuit; invalid local config still blocks all. |
| OpenSpec added requirement/scenario | One foreign-key subscription cannot disable other installations; other installation remains eligible and local-invalid admits zero sends. |
| provider-auth-amendment | Explicitly attaches two-installation/stale-generation/local-invalid controls to AC6/SC-PWAR-6 before R4, without changing R1/R2 DTO/schema/UI consent. |

No contradictory current generic global401/403-stop rule remains in the reviewed author pack.
API origin/auth401/403 refusals are separate ingress boundaries and are unchanged. Historical archives
retain prior wording as history, not active sender instructions. The extra descriptive OpenSpec
adversarial scenario supplements canonical SC-PWAR-6, not an undeclared eleventh SPARC criterion.

Implementation caution within the existing atomic requirement: terminal-event update and matching
binding revoke must share the correct post-network transaction/locks/fence checks. Check the original
generation before revocation, then order/CAS writes so incrementing that generation does not cause
the same transaction to lose its failed(provider_auth) event update. A stale response must never wipe
new endpoint ciphertext/preferences or another installation. A row deleted by erasure is safe discard.
This is feasible transactional ordering to verify in R4/R7, not a new schema requirement or an alleged
implemented defect. Do not repair this with blanket generation-unchecked installation updates.

## Bounded adversarial BDD — required future evidence for AC6/SC-PWAR-6

```gherkin
Scenario: SC-PWAR-6 foreign-key auth failure does not stop another installation
  Given two consenting current installations A and B with independently valid local configuration
  And the controlled local transport returns 403 to A and 202 to B
  When R4 processes A's response and then admits B
  Then A's event is terminal failed(provider_auth) with no retry
  And only A's matching generation is revoked and its encrypted subscription is cleared
  And B reaches its local fixture once and remains unaffected by a global circuit
  And the same isolation assertions hold for a controlled 401 response

Scenario: SC-PWAR-6 stale auth response cannot revoke a rebound generation
  Given A's old generation has an admitted in-flight event
  And A explicitly rebinds under the current identity and a new generation before the response
  When the old event returns controlled 401 or 403
  Then the new generation, ciphertext, selected preferences and schedules remain unchanged
  And no auth-failure retry or global disable occurs
  And terminal completion follows the old event fence or safely discards an erased row

Scenario: SC-PWAR-6 independently invalid local config still admits zero sends
  Given A and B are otherwise eligible but local startup configuration is invalid
  When the sender is constructed or an independently invalid per-admission config is observed
  Then startup refuses or admissions refuse and fixture request count is zero for both
  And neither endpoint response nor its body is used as the authority for global invalidity

Scenario: SC-PWAR-6 response failure cleanup is atomic and bounded
  Given a matching generation and a local 403 response
  When terminal-event update and scoped revoke commit or roll back under a forced DB barrier
  Then failed(provider_auth) and matching-generation secret wipe commit together or both roll back
  And retry/cooldown/day/expiry semantics and unrelated installations remain unchanged
  And logs contain only permitted reason/state counters, no endpoint/key/provider body
```

These are acceptance designs. No sender, local fixture, real PostgreSQL barrier or provider call was
executed in this unit. Controls must exercise actual R4 repository/transport paths, including both
401/403 and stale-generation races, rather than only testing a status-code classifier. Existing
mandatory auth-bypass/injection/cross-tenant/rate scenarios in the archived intent report remain
required; this change adds availability isolation without weakening those boundaries.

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


## Scope retained and actual checks

The quoted current AC and complete Criterion scenarios table above retain nonzero Testable,
Completeness and Traceability for all four stories. Weighted85.75 base/95.75 adjusted is retained
conservatively for unchanged scope; no average is used to waive a blocker. Current AC6 is read with
NFR3 and its explicit amendment/BDD expansion above. The full original intent remains selected OS
meal question plus visible default-off optional actual Free snapshot, truthful preview, same-client
read-only canonical budget, post-lock clock, immutable retry admission and fixed15min expiry.
No quota allocation/debit/reset, Pro/unknown invented number, identity/health/arbitrary text payload
or diary read is permitted. Fixed navigation/fresh auth and public-only cache deny remain unchanged.

Reviewed runtime-contract-freeze records the R0 baseline/type-only wire ownership at2654344 and
mandatory same-DbClient, post-lock clock, small-pool and cross-actor money/FK barriers. This amendment
changes no DTO, migration, endpoint policy, consent, cache or UI contract. R1/R2 may retain their
frozen owned scope; R4 needs this new normative response rule and tests before implementation.
Root must consume this receipt before accepting R4 dispatch. No claim is made about root's dirty
identity preparation or another worker's in-progress code.

Actual checks for this report-only unit: immutable p-replicator1.13.2 scoped regular-copy view with
SHA manifest passes --traceability/--report-revision/--criterion-scenarios:20linked requirement keys,
6algorithms,10AC rows and no gaps/inconclusive; strict noninteractive OpenSpec passes; dz static
skill layout and root growth trace pass; whitespace checks pass. Archive byte equality and unchanged
AC-block assertion pass. Exact argv/status/output and input hashes are in private provider-auth-validation
evidence. Gates establish document consistency, not live protocol behavior or code completion.

No product test/build, whole-feature QE, native API, real subscription, push/email, DNS probe,
production state inspection or deployment was performed. No keys generated or config changed.
A1 actual permission/provider/device delivery remains unverified. R4/R7 still owe real encrypted local
transport, DB generation/concurrency tests and integrated code conformance; existing accepted
requirements and receipts do not substitute that evidence.
