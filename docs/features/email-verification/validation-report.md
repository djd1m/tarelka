# Requirements Testability Analysis
Spec revision: sha256:1237bd8496215f9a86a7615840111cde45d14d6d932d0020c5615de3ecef91ad

Independent VALIDATE, 2026-12-09; reviewer family: codex. Reviewed PLAN commits d12e790 and
fa9be8d, all five SPARC roles, preserved `author-validation-report.md`, OpenSpec proposal/design/tasks/
delta, actual Tarelka auth/session/link/Free/erasure code and selected Clipmkr donor code. This report
judges requirements and feasibility before implementation; it is not runtime verification or code review.

## Summary

**READY for implementation in explicit disabled/test modes.** Four stories, 11 FR, 3 NFR, 10 AC,
16 named scenarios. Average base score 89/100; security +5 separately gives 94/100. No story trips
Testable/Completeness/Traceability floors. No blocker/high requirements finding. The mandatory new
registration boundary must survive implementation, tests and rollback: no account until token proof.

Live sending is unavailable because the owner has no configured sending domain. Actual delivery and
physical iPhone acceptance remain unverified. These are scoped activation/QA limits, not grounds to
weaken mandatory verification or postpone disabled/test code. Existing email/TG login and anonymous
use remain available; old email accounts are not backfilled as verified. No new owner approval gate.

## Results

| Story | Title | INVEST /50 | SMART /30 | Quality /20 | Base /100 | Security bonus | Adjusted | Status |
|---|---|---|---|---|---|---|---|---|
| US-001 | Mandatory pending registration and legacy account verification | 38 | 30 | 20 | 88 | +5 | 93 | READY |
| US-002 | Ownership, replay, revocation and abuse boundaries | 42 | 30 | 20 | 92 | +5 | 97 | READY |
| US-003 | Safari/PWA confirmation and truthful recovery | 38 | 26 | 20 | 84 | +5 | 89 | READY; physical QA open |
| US-004 | Explicit mail configuration, privacy and capacity | 42 | 30 | 20 | 92 | +5 | 97 | READY |

Weights follow shared requirements-validator/references/scoring-system.md, not the author's totals.
INVEST order I/N/V/E/S/T: US-001=0/8/10/8/4/8; US-002=0/8/10/8/8/8;
US-003=0/8/10/4/8/8; US-004=0/8/10/8/8/8. I=0: shared auth/schema/lifecycle seams need coordinated
integration. N=8: implementation details remain open within explicit owner/security decisions.
V=10: ownership, existing access, continuation and honest sending benefits are stated in each story.
US-001 S=4: register replacement plus legacy verification spans multiple implementation units; a
single-sprint claim is unsupported. US-003 E=4: physical device access is unknown. Other E/S scores
reflect bounded existing seams and excluded reset/email-change/magic-login/queue/payment redesign.

SMART order Specific/Measurable/Achievable/Relevant/Time-bound: 6/8/6/5/5 except US-003=6/4/6/5/5.
Quoted numeric checks include FR-2 “Срок ровно 24 часа от времени БД”, FR-5 “cooldown 60 секунд”
and “не более 5 попыток/email за скользящий час, 30/IP-prefix/час, 5/email+IP-prefix/час”, FR-6
“таймаут 8 s” and NFR-3 “touch targets >=44px”. US-003 has measurable geometry and event ordering,
but no focus-refresh latency bound; this is a minor measurement limitation, not a blocking floor.
Time-bound includes before-first-async and refresh on specified lifecycle events, not invented SLAs.
No undefined “fast/easy/scalable” promise was found. Security bonus applies because explicit server
ownership, strict Origin, digest-only tokens, permanent revocation, capacity and secret boundaries exist.

## Criterion scenarios

| Criterion | Scenario |
|---|---|
| AC-email-verification-1 | SC-US-001-1 Регистрация без ложного verified; SC-US-001-5 Обязательная регистрация; SC-US-001-6 Pending нельзя обойти |
| AC-email-verification-2 | SC-US-001-2 Допущенная выдача; SC-US-001-3 Подтверждение; SC-US-001-5 Обязательная регистрация |
| AC-email-verification-3 | SC-US-002-1 Гонка и устаревшие токены |
| AC-email-verification-4 | SC-US-001-4 Отказ провайдера |
| AC-email-verification-5 | SC-US-002-3 Чужой аккаунт и обход auth; SC-US-002-4 Флуд и инъекция; SC-US-004-3 Очистка и ёмкость |
| AC-email-verification-6 | SC-US-003-2 Безопасный fragment и продолжение |
| AC-email-verification-7 | SC-US-001-1 Регистрация без ложного verified; SC-US-002-3 Чужой аккаунт и обход auth |
| AC-email-verification-8 | SC-US-003-1 Другой cookie-контекст; SC-US-003-3 Offline и обновление |
| AC-email-verification-9 | SC-US-002-2 Отзыв и повторный вход |
| AC-email-verification-10 | SC-US-004-1 Матрица конфигурации; SC-US-004-2 Cache и журналы |

## Blocking floor evidence

Nonzero Testable=8 and Completeness=10 for each story are grounded in the following actual AC text
from `01_specification.md`, headings as named, plus its scenario conditions. They are not scores for
runtime artifacts. Traceability=10 for every story references this report's `## Criterion scenarios`:
all ten declared AC IDs have named scenarios, with no undeclared rows.

| Story | Quoted acceptance criterion | Happy / error / edge evidence |
|---|---|---|
| US-001 | AC-email-verification-1: “новый register только pending и обязательная проверка; legacy login не становится новым gate.”; AC-email-verification-2: “допущенная выдача и атомарный confirm того же account.” | SC-US-001-1/2/3/5 success; -4 provider error; -6 pending/login/old-proof bypass and competing registration |
| US-002 | AC-email-verification-3: “replay/expiry/resend и concurrent consume дают максимум один успех.”; AC-email-verification-9: “logout/rebind/erase отзывают старые полномочия, anonymous path доступен.” | SC-US-002-1 serial/concurrent consume; -2 revocation/relogin/consent; -3 wrong owner; -4 flood/injection |
| US-003 | AC-email-verification-6: “fragment до async, fixed internal return, без TG redirect.”; AC-email-verification-8: “безопасный login и refresh PWA” and “физическая приёмка пока не выполнена.” | SC-US-003-1 authorized continuation and cookie isolation; -2 hostile return; -3 offline/reload/me failure/StrictMode |
| US-004 | AC-email-verification-10: “секрет api-only, отсутствие persistent token/cache/log leaks.”; AC-email-verification-5: “auth/origin/strict input/rate/capacity.” | SC-US-004-1 valid/invalid config; -2 secret markers and error headers; -3 capacity/TTL/cleanup edges |

## All named scenarios: semantic validation

This is requirements coverage, not a list of passing tests. The required implementation proofs below
are observable in HTTP, database snapshots or real browser execution.

| Scenario | Given / When / Then checked | Required proof |
|---|---|---|
| SC-US-001-1 | New/legacy email; register/login/me; pending has no account/binding, disabled no writes, legacy retains rights | Before/after account, pending, session, diary, budget plus me/login |
| SC-US-001-2 | Active email owner; send {}; digest-only token/admission committed before accepted202, no quota effect | DB digest/expiry and recipient from DB, unchanged budget |
| SC-US-001-3 | Current and issuing sameaccount bindings; explicit confirm; atomic consume and live verified | One TX, rollback injection, no session creation |
| SC-US-001-4 | Non2xx/timeout/bad2xx/outcome-write failure; send; failed/unknown is honest | Inject adapter failures, bound8s/16KiB/4slots, no held DB connection |
| SC-US-001-5 | Accepted pending, same or foreign anonymous cookie; proof; exactly one verified account and CURRENT-only link | Same-cookie token, foreign token+original password; issuing PWA remains anonymous |
| SC-US-001-6 | Pending/replacement/competing email; login or stale proof; no bypass/second account | Legacy login cannot see pending; hash snapshot revalidation; unique index and rollback |
| SC-US-002-1 | Fresh/replaced/expired token with competing confirms; consume; maximum one commit | Real PostgreSQL barriers, expiry after lock wait, resend ordering |
| SC-US-002-2 | Issuing logout/email-or-TG rebind/erase/stale email; old token; permanent refusal | Logout+same-cookie relogin, both lock orders against confirm, consent unaffected |
| SC-US-002-3 | Missing cookie/wrong account/forged subject; send/confirm; 401/410/422 without foreign mutation | AccountA token cannot verify B; client recipient/id refused; unchanged ownership/Free |
| SC-US-002-4 | Parallel sends/hostile Origin/JSON/injection; real hooks; strict refusal and limits | Two independent PG pools; 60s/5/30/5; malformed JSON before parse limiter; SQL/XSS/CRLF |
| SC-US-003-1 | Other Safari/PWA context; correct legacy login or pending password proof; only authorized current context changes | Separate browser cookies, original PWA ordinary login after foreign pending completion |
| SC-US-003-2 | Fragment plus hostile return; bootstrap; fragment cleared synchronously, memory only, /settings | Earliest script ordering, no third-party script/autologin; no storage/URL/referrer leak |
| SC-US-003-3 | Offline/reload/double mount/me503; open/return; visible recovery, no invented state/duplicate request | Browser intercepts and StrictMode replay; deduplicated focus/visibility cleanup |
| SC-US-004-1 | Mode absent/empty/invalid/disabled/test/resend; config/send; startup refusal or honest correct mode | Each required field independently; production test forbidden, capture synthetic-only, zero test network |
| SC-US-004-2 | Marker secrets through success/error/429/413; render/send; no secret persistence | Real API/page headers, logger captures, bundle/storage/cache/referrer/network inspection |
| SC-US-004-3 | Expired/used rows and full tables; cleanup/admission; <=100 batches and fail-closed caps | 9999+concurrent insert<=10000 per table including pending; active preservation, no cleanup deadlock |

## Security and actual-code feasibility

- **Pending is not an account.** FR-11 says “Не account и не identity для других API”; and “ОДНА TX
  атомарно consumes token, INSERT account ... вызывает существующий linkSessionToAccount”. Existing
  `routes/auth-email.ts` currently inserts active account+links immediately; that path must be replaced,
  not wrapped with an optional verified flag. Disabled refusal precedes pending/session/budget writes.
  Register202 must become its own UI outcome; no success/authenticated display until complete201/me.
- **No magic login or pre-hijack bypass.** Same still-anonymous issuing session plus explicit token is
  authorized original-context proof. Foreign anonymous session additionally needs the password bound
  to the latest pending hash. FR-11 states “внутри TX повторно сравнить pending id/hash”; scrypt work
  stays outside TX and the locked snapshot recheck prevents replacement racing a previously valid KDF.
  Both current and issuing must remain anonymous; wrong authenticated context409, bad proof410,
  missing foreign password428 without consume. Token subject XOR and active email UNIQUE prevent
  pending-to-existing cross-use and competing accounts. Lost proof means new limited registration.
- **Existing ownership.** FR-3 requires current sameaccount, active status, unchanged email and ongoing
  issuing binding. A hint lookup never grants authority. Conditional consume with DB clock is atomic
  with verified update. Missing cookie401 versus all invalid token/ownership410 reveals no subject.
- **Lock order matches real Free code.** `packages/db/src/free-trial.ts:4` takes advisory(740017,1) and
  explicitly requires FIRST before charge/merge/detach. Existing register/login/logout, Telegram paths,
  scan mutations, account erasure TX and final worker use it. New issuance/confirm first take the same
  global lock, then sorted admission locks if needed, subject, sorted sessions, token. Final link calls
  existing budget union once; no network/KDF inside TX. Separate cleanup precedes issuance locks.
  This is feasible and conservative, with throughput contention an implementation measurement, not
  evidence of a current deadlock. No synthetic session expires_at/revoked_at may be introduced.
- **Revocation is permanent.** `create-device-session.ts` has no auth-expiry columns and preserves cookie
  on logout. Therefore FR-4 used_at invalidation in logout/shared link rebind TX is essential; merely
  checking current account_id would revive a token after relogin. Include anonymous issuing logout,
  email and Telegram linkage changes, and request/worker erase. Other issuing sessions are preserved.
- **No quota invention.** Actual `ensureTrialBudget` unions used sums and chooses canonical account
  budget. NFR-1 forbids legacy verify/resend from calling quota/link or creating identity; only final
  registration calls shared link. Foreign completion does not also link original issuing PWA. Existing
  ordinary login later merges its known usage; verify creates no new Free allowance.
- **Abuse and paid calls.** Existing Fastify onRequest limiter is actually before parse, keyed using
  trusted-proxy IP-prefix normalizer; reuse it before schema/KDF. New shared DB cooldown/hourly and
  capacity locks must be atomic across processes and before paid send. Failed/unknown attempts stay
  charged. Capacities include pending, tokens, admission; cleanup does not silently grant space.
- **Privacy/boundaries.** FR-10 strict Origin before parse, JSON4096 strict schema, early no-store and
  no-referrer must include limiter and parse errors, not only handlers. Parameterized SQL, escaped HTML,
  mailbox CRLF validation and controlled logger fields cover injection. Keys remain API only; no
  tokens in storage/analytics/query/response. HMAC key is independent, separated by email/IP purpose.
- **Transport.** Fixed HTTPS endpoint and redirect:error avoid caller-controlled outbound targets;
  bounded abort/body/concurrency with finally-release prevents connection retention. Commit issuance
  before network, update outcome separately, never recreate revoked/deleted token. Provider accepted
  is not mailbox receipt, and accepted/failed/unknown never proves address ownership by itself.

## Findings and implementation obligations

**EV-V1 — Important existing UI seam, already prohibited by the accepted contract.** Actual
`apps/web/app/layout.tsx` includes Telegram's `beforeInteractive` external script and
`TelegramAutoLogin` globally. A child-page useEffect fragment clear cannot satisfy FR-7 “ДО
fetch/login/analytics” or NFR-3 “не имеет сторонних scripts/analytics”. Implementation must exclude
both fixed confirmation paths from inherited Telegram SDK/autologin and clear fragment at the earliest
trusted synchronous bootstrap before async scripts. Keep one in-memory owner across StrictMode;
plain nested page mount is insufficient. Verify actual emitted HTML/script order and browser requests.
Coordinator acknowledged this obligation; no broad auth redesign or spec change is needed.

**EV-V2 — Minor role-document omission, no missing requirement.** `03_architecture.md` lacks the
explicit “Reconciliation with Pseudocode” block required by sparc-prd-mini. Independent reconciliation
here found no logical/storage mismatch: account nullable verified; pending id/email/hash/created/expiry;
token XOR account/pending, digest/email/session snapshot/expiry/used/delivery enum; admission HMAC keys;
existing device_session without expiry/revoked columns. All eight algorithms were compared: boundary,
legacy state, admission/issuance, delivery, existing confirm, pending completion, revocation/cleanup,
browser/PWA. Architecture and algorithms agree on transaction and subject/session semantics. Author/
integration should append this concise reconciliation block to architecture; no spec edit required.

**EV-V3 — Minor source/report correction.** The author's growth applicability statement was too broad:
`docs/product-discovery-brief.md` has FR-GROWTH-001..007 seeds, so the shared project-level growth check
is applicable. All seven exact IDs survive in `docs/Specification.md`; no dropped seed found. The
SPECULATIVE seed is labelled and bounded there rather than silently promoted. Growth trace +5 is a
separate project-level observation, not added repeatedly to these authentication-story scores.

Operational caveats are named, not implementation blockers: owner sending domain/From/key/DNS not
configured; real mailbox receipt unobserved; physical iPhone untested; global-lock contention unmeasured.
No runtime proof is inferred from mock design, provider docs, or this validator's approval.

## Required security BDD examples

```gherkin
Scenario: Foreign anonymous token alone cannot create an account
  Given a valid pending token issued by a different still-anonymous session
  When the current anonymous session confirms without the original password
  Then registration_password_required is returned with status 428
  And token, account, bindings, diary and Free usage remain unchanged

Scenario: Injection is refused through real request hooks
  Given a hostile Origin or strict-schema SQL/XSS/CRLF payload with extra account fields
  When a verification POST reaches the actual Fastify server
  Then Origin or schema rejection occurs before protected writes and provider calls
  And every response retains private no-store and no-referrer

Scenario: Another account cannot consume a legacy owner's token
  Given a token for account A and a current authenticated account B
  When B explicitly confirms A's token
  Then generic verification_invalid is returned with status 410
  And neither account nor its sessions, diary or Free usage changes

Scenario: Distributed sends enforce admission before spending
  Given independent PostgreSQL pools and 20 simultaneous sends for one normalized email
  When the requests reach admission within 60 seconds
  Then at most one token/admission and provider call are admitted
  And rejected requests preserve previous tokens and return the actual Retry-After
```

## External feasibility independently checked

Opened primary pages on 2026-12-09, read-only. Capability CONFIRMED is distinct from owner readiness:

| Capability | Primary evidence and short quote | Judgment |
|---|---|---|
| POST fixed /emails with sender/recipient/body, JSON id | [Send Email](https://resend.com/docs/api-reference/emails/send-email): “Start sending emails through the Resend Email API.”; endpoint/parameters/id response read | CONFIRMED; valid id means API acceptance only |
| Owner sending domain | [Verified Domains](https://resend.com/docs/dashboard/domains/introduction): “add and verify at least one domain” | Capability CONFIRMED; this owner's domain unconfigured |
| Restricted independent key | [Manage API keys](https://resend.com/docs/dashboard/api-keys/introduction): “permission, and optional domain restriction” | CONFIRMED; no key created/read/reused |
| Per-issuance retry identity | [Idempotency Keys](https://resend.com/docs/dashboard/emails/idempotency-keys): “Idempotency keys are kept in the system for 24 hours.” | CONFIRMED; fixed row UUID key, no background retry implied |

## Mechanical checks and limits

Actual official package checker is `/var/lib/tarelka/diary-pipeline-20261209/tools/p-replicator-1.13.2/package/scripts/check-pipeline-gaps.sh`,
with explicit role-map sources `/home/.claude/commands/feature.md` and
`/home/.claude/skills/sparc-prd-mini/SKILL.md`. Full-tree run: traceability PASS (15 features), but
report-revision and criterion-scenarios NOT-ESTABLISHED, exit2, due to unrelated legacy missing/stale
reports. That full-tree failure is retained, not relabelled PASS. Feature-only regular-file gate view,
verified byte-for-byte against this revision: exit0, traceability PASS (24 requirements/24 unique
algorithm claims), report-revision PASS, criterion-scenarios PASS (all10AC). Receipt records exact commands
and terminal results. Completion gate intentionally not claimed: implementation tests do not exist yet.
Strict OpenSpec under actual Node22: `validate email-verification --strict --no-interactive` exit0,
“Change 'email-verification' is valid”. No runtime tests/lint/build or database mutations were performed.

Requirements decision applies only to SHA above; any specification edit requires fresh validation.
Remaining implementation/testing/review work is explicitly open in 05_completion and OpenSpec tasks.
