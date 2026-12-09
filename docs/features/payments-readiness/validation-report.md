# Requirements Testability Analysis
Spec revision: sha256:d05b90139a96f94e52e9730a646b234d2e58933973ab9bd33fe251676f5d5a0a
Source author commit: ddefb168656998b5722c5963f612b5e4a2d1faad
Code baseline: ede56e05eddf29b82c282a421b91cd9b8caf6054
Reviewer family: codex
Review date: 2026-12-09 UTC
Phase: independent VALIDATE; documentation and read-only source review only
Verdict: 🔴 NEEDS WORK — one blocking plan gap (V-PAY-01)

## Summary

Three user stories, six FR, three NFR, six AC and six algorithms were analyzed across all five SPARC documents and four OpenSpec files. The weighted average is 87.33/100 before the specific-security bonus, 92.33/100 after it. No requirement falls below 50 and no Testable/Completeness/Traceability floor is zero. Nevertheless, V-PAY-01 blocks implementation: the declared erase/create exclusion has no dispatch linearization contract. An average cannot waive a substantive blocker.

This assesses a prospective contract. No application tests, PostgreSQL races, browser flows, build, provider API/shop requests, fiscal submission, charge, refund, payout, deployment or production change were performed. Public documentation retrieval is independent research, not a merchant API call. Missing real keys and an unavailable object-store fixture are future evidence gaps, not reasons to block disabled synthetic implementation.

## Scope and evidence

Read `01_specification.md`, `02_pseudocode.md`, `03_architecture.md`, `04_refinement.md`, `05_completion.md` and the complete payments-readiness OpenSpec change at the source commit above. Inspected actual provider normalization/HTTP, checkout, webhook application, renewals, bootstrap, first-paid helper, migrations010/019, commission, payout writer/CSV, earnings snapshot/cursor, owner guard, account deletion, erasure worker, `/pro` and return view, HTTP rate limit/privacy boundaries, and public offer §5.2. Existing safeguards and defects are treated as code facts, not inherited CLAUDE runtime claims.

Read-only Clipmkr HEAD was independently confirmed as `d35c15bdbf3f01e4188d4a7494f06bc021b38906`. Its fiscal confirmation documents and actual receipt serializer establish the referenced VAT1/service/full_payment selection; its durable intent, GET recovery and refund review paths are useful source evidence. Its verified account-email restriction is deliberately unsuitable for Tarelka Telegram users with email=NULL. No donor keys or private runtime profile were read or copied. Historical donor acceptance does not prove current Tarelka activation.

The local requirements-validator skill and scoring/report/INVEST/SMART/BDD references, project security/testing/secrets instructions, feature lifecycle, honest configuration, swarm receipts and incoming webhook rules governed this review. Two referenced root rule files (`security-operation-order.md`, `fail-closed-defaults.md`) are absent at the documented location; the corresponding concrete rules are present in project security/config code and were reviewed. No fabricated file contents or tool result is assumed.

## Criterion scenarios

| Criterion | Scenario |
|-----------|----------|
| AC-payments-readiness-1 | SC-US-001-1 — Explicit fiscal configuration and exact synthetic wire receipt |
| AC-payments-readiness-2 | SC-US-001-2 — Telegram receipt contact and immutable bounded checkout recovery |
| AC-payments-readiness-3 | SC-US-001-3 — Verified exact purchase application, fiscal state and replay races |
| AC-payments-readiness-4 | SC-US-003-1 — Exact cumulative partial/full refunds in either arrival order |
| AC-payments-readiness-5 | SC-US-002-1 — Manual repayment, exact intent return and zero background create |
| AC-payments-readiness-6 | SC-US-003-2 — Versioned resolution, affected accrual hold and erasure contention |

## Acceptance criteria scored (verbatim)

These are the actual acceptance criteria from `01_specification.md`, not inferred promises. They support nonzero Testable and Completeness scores below. Traceability points refer to this report's exact `## Criterion scenarios` table; scenario names are prospective cases, not test execution evidence.

### Quoted AC-payments-readiness-1

> SC-US-001-1: Given fake, incomplete or malformed fiscal profiles and each absent/empty/invalid input, when config is loaded, then fake stays labeled and external checkout refuses before provider POST; a complete synthetic valid control serializes exactly the chosen receipt profile.

### Quoted AC-payments-readiness-2

> SC-US-001-2: Given an active Telegram account with email=NULL and a valid confirmed billing contact, when two same-key requests and two different-key requests race, then one immutable intent/provider payment exists; changed recipient conflicts, no auth identity changes, and contact/price/profile changes after creation cannot change retries. Known ID uses GET after24h; unbound ambiguous intent at23h never POSTs again.

### Quoted AC-payments-readiness-3

> SC-US-001-3: Given success, forged origin/shop/test/metadata/amount, duplicate, unavailable provider, erased owner and fee_missing variants, when webhook/reconcile race, then only valid funded intent receives one grant and fixed first-paid decision; failures cannot poison dedup, fabricate net, shorten another period or revive an erased account. Fiscal status is independent of payment and mailbox status.

### Quoted AC-payments-readiness-4

> SC-US-003-1: Given refunds of 100 then200 minor on a1000 minor payment, duplicates/reordering/over-refund and refund-before-success, when notifications race, then total=300 and partial, no automatic revoke/full clawback; final700 yields full exactly once, stays review until a version-matching explicit resolution, and later success does not regrant.

### Quoted AC-payments-readiness-5

> SC-US-002-1: Given active-future, canceled-future, expired-active, past_due-expired, fake and unknown purchase states, when user views `/pro`, returns with an intent or the maintenance timer runs, then only an explicit eligible checkout click POSTs payment, exact intent is polled <=20 times/1.5s, expired rows allow manual repayment, and all unknown/canceled/review/receipt states use evidence-based copy. Page opens/GET/renewal ticks create zero payment requests.

### Quoted AC-payments-readiness-6

> SC-US-003-2: Given partial/full review, original accrual500 and prior clawback100, when authorized owner resolves target200, then append delta=-100 once; target<100 or>500, stale digest/end, foreign owner, malformed body and unsafe multi-funded set_end fail with zero financial/access changes. Simultaneous refund/resolution/payout cannot pay contested remainder. Erasure during create/refund/resolution leaves no recipient PII or restored access. Historical sums and lossless pagination remain complete.

## Weighted INVEST / SMART / quality scoring

Use the skill's actual additive weights: INVEST I/N/V/E/S/T = 8/8/10/8/8/8 (50); SMART S/M/A/R/T = 6/8/6/5/5 (30); quality Traceability/Completeness = 10/10 (20). Security +5 is outside that 100-point base, capped at100; growth is +0 because acquisition/adoption is expressly outside this feature. No security penalty is hidden. Specific security criteria exist for all stories. Fixed financial invariants are not penalized as an absence of negotiability: the story outcomes leave execution choices, while the architecture constrains unsafe choices.

| Story | AC scored | I | N | V | E | S | T | INVEST /50 | SMART S/M/A/R/T /30 | Traceability /10 | Completeness /10 | Base /100 | Security | Final /100 |
|---|---|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---:|---:|---:|
| US-001 durable checkout | 1,2,3 | 8 | 8 | 10 | 4 | 4 | 8 | 42 | 6/8/3/5/5 =27 | 10 | 10 | 89 | +5 | 94 |
| US-002 manual repayment/status | 5 | 0 | 8 | 10 | 8 | 8 | 8 | 42 | 6/8/6/5/5 =30 | 10 | 10 | 92 | +5 | 97 |
| US-003 exact refunds/review | 4,6 | 0 | 8 | 10 | 4 | 4 | 8 | 34 | 6/8/3/5/5 =27 | 10 | 10 | 81 | +5 | 86 |

US-001 is independently demonstrable against synthetic provider/auth fixtures already supported by this codebase; its dispatch/erasure interaction reduces Estimable and Achievable. Checkout+verified application spans schema/API/provider/UI, so Small receives the two-sprint band provisionally rather than claiming demonstrated one-sprint delivery. US-002 depends on US-001's exact owned intent contract, so Independent=0; it is otherwise a bounded timer/UI change with 20 polls/1500ms, explicit expiry, and zero background POST. US-003 depends on original intent/payment/accrual evidence, so Independent=0, and spans multiple monetary writers and erasure; its sizing is likewise provisional and erase semantics reduce estimation/achievability. These deductions do not create new approval gates or pretend to be measured implementation time.

All three stories state a concrete user benefit. The quoted AC cover success, refusal, replay and concurrency edges. Numeric limits and observable outcomes make Measurable nonzero: one grant; 23h/24h; 100+200+700/1000; 100→200/500 clawback; 20 polls; no POST on reads. Time-bound includes the temporal safety conditions in the quoted AC plus the shared 5s/15min/72h NFR, not an invented latency SLA. The zero floors are independently checked per story: T=8, Completeness=10 and Traceability=10 for each. The report's substantive blocker remains controlling despite these artifact scores.

Every FR/NFR has a contract/scenario: FR1/NFR1→AC1, FR2→AC2, FR3/NFR2→AC3, FR4→AC4, FR5→AC5, FR6/NFR3→AC6. NFR1 transport/input/privacy also applies across all six; NFR2 locks/bounded ownership applies to AC2–6. This is coverage, not proof the code already conforms.

## Findings and required changes

### V-PAY-01 — BLOCKER / C2,C3,C8: erase can win before dispatch but checkout still POSTs retained contact

Location: `02_pseudocode.md` Durable checkout steps1,3,5,6 (lines40–45); `01_specification.md` NFR-payments-readiness-3; `03_architecture.md` Security Architecture; AC2/AC6.

Concrete interleaving: checkout locks an active account, snapshots contact and commits the intent (step3). Pause the request before first provider dispatch. `erase_all` acquires its budget/account locks, marks erasing and scrubs contact/fingerprint, then commits. Resume checkout with its old in-memory snapshot: step5 only describes age/first_dispatch_at; step6 POSTs the original contact and creates an external payment. The active/scrub check is explicitly after the external return, so it only suppresses the confirmation URL/local grant. It cannot undo that external send. The same issue exists for a queued same-key POST retry. AC6's local no-PII/no-restored-access result can still pass while NFR3's new-create prevention fails.

Required plan correction: name the durable dispatch authorization/erasure linearization point under the established account-first lock order. Re-read active state and non-scrubbed snapshot in the dispatch claim; no request may dispatch solely from the old step3 return. Specify what a claim committed before erase means for an already authorized/in-flight external request, how erase invalidates undispatched/retry claims, and how the actual sender checks cancellation/generation before invoking transport. Do not promise recall of a provider request already sent. If physical no-POST-after-erase-commit is the required meaning, account for the send/commit race with a feasible coordination contract; a second unlocked status read alone does not establish it. Keep provider network outside SQL transactions and preserve the existing erasure deadline. Either state a precise authorization-boundary guarantee and residual in-flight limit, or supply the stronger serialization design; the current unqualified wording plus algorithm does neither.

Required falsifying scenarios: (a) pause after intent commit and before dispatch claim, let erase commit, then resume: provider POST count=0 and contact remains scrubbed; (b) authorize dispatch first, then erase: outcomes obey the documented in-flight rule and never restore contact/access; (c) pause an ambiguous same-key retry, let erase commit, then resume: no fresh dispatch; (d) a stale process/generation cannot use a cached contact to bypass the dispatch decision. Run future proofs with real PostgreSQL barriers and actual adapter transport counters. No such test was run in VALIDATE.

### V-PAY-02 — MEDIUM / C6,C8: checkout's completed response is absent from its API contract

`02_pseudocode.md` Durable checkout step6 correctly permits succeeded/canceled without a redirect, but the API table only documents201 intent_id/redirect_url. Define the discriminated successful response/status code for pending vs paid/canceled/held and nullable redirect, so P3 and P4 agree. Freeze `return_url` or explicitly define its versioned derivation as part of the exact provider request: snapshot fields currently enumerate receipt/offer/identity, while the old route rebuilds return URL from mutable appOrigin. The repeat provider POST must use identical request bytes/semantics, not merely the same amount/email. This is a contract completion item, not an additional monetary capability.

### V-PAY-03 — MEDIUM / C2,C3: preserve the declared bound at the actual transport/read boundary

The existing Yoo adapter calls `response.text()` and then checks JS string length. That does not enforce a64KiB byte/read budget for a chunked or multibyte response. NFR1 is adequate to require a real bound, but implementation must replace this inherited behavior with a capped byte reader and ensure the <=5s budget covers body consumption. Test absent/false Content-Length, >64KiB chunked body, multibyte bytes, redirects, non-JSON, and a stalled body. The configured API origin is fixed; incoming object IDs never select a URL. No SDK or new transport dependency is needed. This finding does not block the plan independently of V-PAY-01.

## Contract feasibility and adversarial conclusions

- **Receipt/config/contact:** explicit selected Yoo profile is supported; absent/empty/invalid enums must refuse external POST and fake must stay visibly synthetic. Confirmed billing email is not verified identity, cannot mutate login/recovery/merge, and works for Telegram email=NULL. Current disabled registration mail state does not create a checkout mail-verification dependency.
- **Provenance/recovery:** immutable provider/environment/shop plus exact amount/RUB/order, conditional provider binding, known-ID GET-only recovery and23h stop are feasible with current adapter/DB. Legacy unknown rows must refuse without guessing/backfill. One open new intent and account serialization prevent distinct-key multiplication. A timed-out POST is unknown; no extra subscription grant may be used as recovery.
- **Application/webhook:** actual source already uses origin+GET before writes; Yoo does not offer a signature to blindly require. Preserve both IP trust path and fetched identity validation. Dedup claim and writes share a transaction; invalid/503 cannot poison a valid retry. Success/reconcile/refund ordering needs one fulfillment marker, preserving migration019 fixed/none/legacy_unresolved and account NO KEY UPDATE for cross-account FK safety.
- **Refunds/resolution:** exact immutable refund IDs and sum≤gross distinguish partial/full; preserve access until bounded explicit owner action. Digest/expected-end/idempotent audit and cumulative clawback≤original accrual are executable. `set_end` must prove single funding and cannot erase unrelated periods; preserve is available for multi-funded rights. A full unfulfilled purchase grants nothing; a partial held purchase can grant the frozen period once under review. Existing 50% net/default or individual rate/hold/calendar semantics are unchanged.
- **Payout consistency:** shared partner lock and recheck are necessary in all success/refund/resolution/payout writers, not just the new endpoint.500 accrual/100 prior clawback yields balance400, hold400, payable0. No whole-partner freeze and no double-counted negative. Earnings/CSV must read ledger+hold from one consistent SQL statement or read snapshot at the same cutoff; the existing earnings repeatable-read snapshot and microsecond cursor are established code edges to preserve. A payout committed before external refund arrival cannot be retroactively prevented.
- **Lock/FK/network:** account→intent→payment→sorted partner→subscription→audit, plus budget→account on erasure, is feasible if every writer/helper conforms. Payout never waits back on account/payment. New unowned tombstones use their separate full-identity advisory serialization and never later acquire account. First-paid helper's payment FK means insert the verified payment before its decision insert while retaining the account lock; algorithm prose is conceptual, not permission to violate immediate FK constraints. Prove crossed partner/account cases on real PostgreSQL. No network in transaction.
- **Manual UI/privacy:** remove renewal-create registration and every background/saved-method create route; GET reconciliation is bounded and cannot create purchases. Exact owned intent status, no-store including error branches, bounded polling/account switch cancellation, unknown-state copy, provider fiscal registration independent of mailbox delivery, immediate local contact/digest scrub, and tombstones that never reattach an erased owner are appropriate. V-PAY-01 is the remaining undefined boundary.
- **Migration/release:**022 is additive,021 remains PWA, old ledger/provenance/first-paid facts remain untouched; new uniqueness must coexist with legacy uniqueness without adoption. Release fake/disabled, quiesce monetary writers, preserve audit on rollback, never restore old blanket refund code over new history. No new global orchestrator or economic/licence change is justified.

## BDD scenario designs (not executed)

Each named SC below expands its AC into explicit success/error/edge cases; security cases in the following section supplement every applicable SC. Cases use synthetic identities/credentials and no live provider calls.

### SC-US-001-1 — Explicit fiscal configuration and exact synthetic wire receipt

Given external mode and explicit1/service/full_payment/yoo_receipt plus synthetic shop/test credentials, when a confirmed contact is checked and the actual adapter serializes a one-item request, then customer email and exact RUB sum/profile/internet=true are present, and tax_system_code/timezone are absent. Given each missing, empty, misspelled or unmapped required field, when config loads, then external create is unavailable before provider POST. Given VAT2 or prepayment/third-party scenario, when selected, then refuse unsupported profile. Given fake mode, when rendered, then label simulation and claim no receipt/merchant readiness. Edge cases include254-byte contact, invalid CR/LF/dots/domain,128-character description, safe-integer amount and transport bounds in V-PAY-03.

### SC-US-001-2 — Telegram receipt contact and immutable bounded checkout recovery

Given active Telegram email=NULL, when two same-key requests race, then one intent/provider identity and frozen request result. Given two distinct keys racing, then exactly one open intent and the other returns its owned pending conflict. Given a changed contact/body on a reused key, then409 and no POST; changes to current price/profile do not alter its frozen retry. Given linked provider ID older than24h, then only GET; given unbound ambiguous age23h, then review and zero POST. Given provider timeout or transaction rollback, then unknown/rolled-back result and no invented successful payment. Add V-PAY-01's erase-before-dispatch and stale-retry barriers before accepting this SC.

### SC-US-001-3 — Verified exact purchase application, fiscal state and replay races

Given a verified correct funded intent, when webhook and reconcile race, then one payment/entitlement/accrual decision and immutable first-paid result. Given forged origin, shop, test, metadata or amount, then no grant and no poisoned dedup. Given provider503, then retryable503 with no claim; next valid delivery remains applicable. Given fee_missing, then payment may succeed but net/commission stay unknown/held. Given erased owner or a fully refunded/held record, then no new access/contact; given fiscal pending/canceled/unknown, then show that exact independent state, never mailbox delivery. Crossed referred accounts and different shops sharing provider IDs exercise FK/identity isolation.

### SC-US-003-1 — Exact cumulative partial/full refunds in either arrival order

Given a1000minor verified purchase, when distinct refunds100and200 race with duplicates/reordering, then immutable sum300/partial and unchanged existing entitlement/accrual. Given final700, then full and reopened exact digest once, without an automatic whole clawback. Given overrefund or same refund ID with changed payment/amount, then rollback/refusal and unchanged prior sum. Given refund before success, then establish held verified original and first-paid decision, grant nothing, retain all refund facts; later success cannot bypass review. Given a resolved partial followed by another refund, then reopen hold without letting an old resolution replay clear it.

### SC-US-002-1 — Manual repayment, exact intent return and zero background create

Given active/canceled with future paid end, when explicit checkout is clicked, then already_subscribed; given expired-active/past_due-expired, then permit a new manual checkout. Given page open, status GET or maintenance tick, then provider create count0. Given a return intent while another purchase already funds the account, then only the returned intent controls the displayed outcome. Given timeout, canceled, partial/full, held or fiscal pending/canceled, then display evidence-based state and no charge-absence/automatic-refund promise. Given fake, then display simulation. Given20polls/1500ms, unmount or account change, then stop polling and prevent stale account data from rendering.

### SC-US-003-2 — Versioned resolution, affected accrual hold and erasure contention

Given original accrual500/prior clawback100/current digest, when owner chooses target200, then append exactly-100 and immutable audit once. Given same key/hash replay, then return that receipt only; given changed hash, stale digest/end or target<100/>500, then409/422 with zero mutation. Given set_end on multi-funded/unlinked/unfulfilled rights or start>=new_end, then reject; preserve leaves unrelated periods intact. Given held partial and preserve, then grant frozen period/accrual once; given full unfulfilled, grant nothing. Given refund/resolution/payout contention under the partner lock, then no contested remainder is paid and no negative outgoing payout. Given>200history rows/microsecond collisions, then aggregates and lossless pagination remain exact. Given erasure races, then contact/fingerprint stay scrubbed, tombstones cannot regain owner/access, and V-PAY-01's dispatch semantics are enforced.

## Mandatory security BDD

| Scenario | Given / When / Then | Applies to |
|---|---|---|
| SEC-AUTH-BYPASS | Given anonymous, missing/forged cookie, inactive or non-owner actor; when checkout/status/review is called with another account's ID; then401/404 as contracted, no contact leakage, intent, provider POST, grant or resolution. A callback without cookie still requires source+remote verification. | SC-US-001-2/3, SC-US-002-1, SC-US-003-1/2 |
| SEC-INJECTION | Given SQL/XSS/CRLF payloads, extra JSON properties, malformed UUID/cursor/email/evidence_ref and non-finite/out-of-safe-range money; when request enters each user/provider boundary; then reject before claim or parameterize closed valid text, never execute/render HTML or log receipt payload. Script strings in provider descriptions cannot run. | all SC |
| SEC-CROSS-TENANT | Given accountsA/B and shops/test-live identities with colliding object IDs; whenA guessesB's intent/review or a foreign callback suppliesA's metadata; then404/verification refusal and no foreign balance/contact/access change. Erased tombstone is never adopted byB. | SC-US-001-2/3, SC-US-003-1/2, SC-US-002-1 |
| SEC-RATE-BEFORE-PARSE | Given the existing configured mutate/read budget exhausted for an IP prefix; when invalid JSON checkout/review or guessed status requests arrive; then429 plus Retry-After/RateLimit headers before body parsing/provider work. Below limit valid owner control still succeeds. No new login or account lockout policy is introduced. | all HTTP SC; checkout/review specifically |
| SEC-CSRF-CACHE | Given authenticated cookie and hostile Origin/cross-site request; when checkout/resolve is attempted; then same-origin refusal before mutation. Given owner/nonowner/error responses or SW offline replay; then no-store/private API exclusions prevent cross-user cached receipt/status; no permissive CORS. | SC-US-001-2/3, SC-US-003-2, SC-US-002-1 |
| SEC-TRANSPORT-LOG | Given redirect, arbitrary API-base input, malformed returned confirmation URL, slow/chunked oversized response, untrusted forwarded source chain and provider error; then fixed HTTPS destination, bounded bytes/deadline, trusted-origin verification and closed error; logs contain no Authorization/contact/snapshot/raw body or confirmation query. | SC-US-001-1/2/3, SC-US-003-1/2 |

## Independent primary-source verification

Fresh public documentation opened2026-12-09. These are provider capabilities and parameter semantics, not legal/tax certification or proof of Tarelka's shop configuration.

| Primary source | Independently checked consequence |
|---|---|
| [Fiscal parameter values](https://yookassa.ru/developers/payment-acceptance/receipts/54fz/yoomoney/parameters-values) | VAT1 means no VAT and VAT2 means0%; service/full_payment are supported. Owner's referenced choice is technically serializable; no new tax regime is inferred. |
| [Receipt payment flow](https://yookassa.ru/developers/payment-acceptance/receipts/54fz/yoomoney/payments) | Receipt customer/items accompany payment; receipt_registration is an independent status, not delivery evidence. |
| [Interaction format](https://yookassa.ru/developers/using-api/interaction-format) | Idempotent POST guarantee lasts24h; GET is idempotent and HTTP500 does not establish transaction failure.23h local stop is conservative and known-ID GET recovery remains necessary. |
| [Incoming notifications](https://yookassa.ru/developers/using-api/webhooks) | Status retrieval and published source IP checks are available; no invented Yoo HMAC requirement. Check trust of proxy-derived address before remote verification/writes. |
| [Refunds](https://yookassa.ru/developers/payment-acceptance/after-the-payment/refunds), [refund receipts](https://yookassa.ru/developers/payment-acceptance/receipts/54fz/yoomoney/refunds) | Partial/full refunds and separate fiscal registration are supported; operator partial refund receipt work is external to this local resolution endpoint. |
| [Yoo receipts](https://yookassa.ru/developers/payment-acceptance/receipts/54fz/yoomoney/basics) | Fiscalization requires actual provider/merchant enablement; API serializer alone does not activate it. |
| [Official OpenAPI](https://yookassa.ru/developers/api/yookassa-openapi-specification.yaml) | Independent public download HTTP200,347630bytes, SHA256 cf712568e17c3b06d2c858d2601cf4f74e8600a52b7c708a2b3bfcdf52fc650e, matching author evidence. ReceiptData/TaxSystemCode states Yoo ignores tax_system_code; internet is boolean, timezone is required only for marked goods. The chosen online service serializer can omit timezone/tax-system code. |

## Challenge disposition

The existing `dz challenge` output is an adversarial assignment, not a completed review. This reviewer considered all eight questions: C1 no new service/SDK/orchestrator or unowned architecture degradation; C2 dispatch/erase blocker and transport warning above; C3 add falsifying pre-dispatch cases, retain actual adapter/PG/browser/mutation proofs; C4 no speculative recurring/reminder/prepayment abstraction needed; C5 fiscal selection is expressly owner-confirmed by reference and billing contact is explicitly unverified; C6 completed checkout wire response requires closure; C7 scope is justified by existing charge/refund/accounting defects and safe release; C8 dispatch execution contract must be specified before code. This is a single Codex independent validator review, not a completed cross-family panel.

## Executed checks and limits

Actual immutable checker, scoped regular-copy hash manifest, OpenSpec strict, dz static and diff results are recorded in the accompanying private validation receipt/check-results. Scoped checks compare this feature only and do not waive unrelated historical global report debt. A planned test title in Completion is not an existing file or proof of implementation; completion/runtime gates are intentionally future gates.

## Next gates

1. Author corrects V-PAY-01 in the normative plan and closes the response/request details in V-PAY-02; rerun independent VALIDATE on the new exact specification SHA. This report must not be relabeled READY without revalidation.
2. Only after a non-blocked contract, implement under the documented isolated ownership; retain022/021 reservations and financial invariants. Require real PostgreSQL barrier races, actual adapter HTTP capture, browser network flows, mutation red/restored-green, migration fixture hashes and required full checks. V-PAY-03 must be tested at the body reader.
3. Independent code/security review and QE on final integrated commit; root freezes actual final main after other feature releases rather than treating this older code baseline as final.
4. Release code in explicitly fake/externally disabled mode. Separately verify protected Tarelka-specific keys/explicit test flag, read-only merchant identity/fiscalization, callback/return/proxy path, owner retention/manual refund procedure and authorized actual receipt registration evidence. No repeated VAT/tax permission question is needed for the already selected donor profile. Missing credentials block activation only; no provider refund or payout request is authorized by this validation.
