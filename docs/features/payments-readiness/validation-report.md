# Requirements Testability Analysis
Spec revision: sha256:6987d7a5bd29af9259b463a28c2126b2024b3d5f2a9f6f381491d62fc2b0aa3d
Source author commit: b56758d5be6782104b2be1eacf37843914fb2ac6
Source revision applied in review worktree: 36cf7c2
Initial independent report commit: 448f39c6d5b2a26445dd2c515fb4f79873f35cb6
Reviewer family: codex
Review date: 2026-12-09 UTC
Phase: fresh independent VALIDATE of revised plan; no implementation
Verdict: 🟢 READY for implementation — no unresolved plan blocker

## Summary

All three original findings are closed in the revised normative contract. The original NEEDS WORK report is preserved byte-for-byte as `initial-validation-report.md`, SHA2561ba894dac013bc1137974660f51b7c125b000482ec1273900ba6cf454eb21140, against the former specification d05b90139a96f94e52e9730a646b234d2e58933973ab9bd33fe251676f5d5a0a. This is a new assessment of the SHA above, not a relabeling of that report.

Three stories, six FR, three NFR, six AC and six algorithms remain in scope. Weighted base average89.33/100, specific-security-adjusted94.33/100; lowest adjusted story89. All Testable/Completeness/Traceability floors are nonzero and every declared AC has exactly one named scenario below. The verdict permits implementation of disabled/synthetic code under the documented lifecycle. It is not proof of working payments, admission races, fiscalization, live merchant capability, receipt delivery or production readiness.

## Evidence and review boundary

Read all five revised SPARC documents, all four payments OpenSpec files, the initial independent report and the author's revision receipt. Applied the exact nine-file author correction to the original review worktree; author source and applied copy hashes are checked privately. The previously audited payment/provider/checkout/webhook/renewal/commission/first-paid019/payout/CSV/earnings/erasure and frontend code edges remain applicable source evidence. Product code was not changed by this correction. The actual sender/DB/token/reader behavior does not yet exist; no application microtests, PostgreSQL races, transport fixtures, browser tests, build, merchant/shop API request, payment, refund, payout, migration or deployment was run here.

The local requirements-validator skill, its weighted scoring/floors/report/INVEST/SMART/BDD references, project security/testing/secrets rules and feature lifecycle/honest configuration/terminal receipt contracts remain the rubric. Initial review recorded two absent referenced root rules; no missing rule was fabricated. This is one independent Codex validator, not a cross-family completed panel; dz challenge emits an assignment, not a review result.

The root's current releases supersede the plan's old code audit baseline ede56e0. Current source independently shows `session_reset_required` in auth-email `/me` and checked logout/reload recovery in web; payment active-account checks must retain that behavior without mutating auth locks or making billing contact a login identity. R0 must freeze actual latest integrated main after the other releases/dependency patches before implementation. This report does not attest production browser/audit results relayed by root. PWA permission/notification wording is separately validated; it does not alter this monetary contract. Payments022/PWA021 remain reserved.

## Criterion scenarios

| Criterion | Scenario |
|-----------|----------|
| AC-payments-readiness-1 | SC-US-001-1 — Explicit fiscal profile and bounded raw-byte provider transport |
| AC-payments-readiness-2 | SC-US-001-2 — Immutable Telegram checkout, exact bytes and sender admission |
| AC-payments-readiness-3 | SC-US-001-3 — Verified exact intent application and replay isolation |
| AC-payments-readiness-4 | SC-US-003-1 — Exact cumulative partial/full refunds in either order |
| AC-payments-readiness-5 | SC-US-002-1 — Manual repayment, discriminated result and exact intent return |
| AC-payments-readiness-6 | SC-US-003-2 — Versioned resolution, affected hold and causal erasure races |

## Acceptance criteria scored (verbatim)

Quoted from `01_specification.md` headings below. These actual artifacts support nonzero Testable and Completeness; this report's `## Criterion scenarios` is the artifact for nonzero Traceability. The quotes and scenarios are not executed test results.

### Quoted AC-payments-readiness-1

> SC-US-001-1: Given fake, incomplete or malformed fiscal profiles and each absent/empty/invalid input, when config is loaded, then fake stays labeled and external checkout refuses before provider POST; a complete synthetic valid control serializes exactly the chosen receipt profile. Actual adapter tests reject raw bytes>65536 despite absent/falsely short Content-Length or multibyte chunks, cancel redirect/non-JSON/invalid UTF-8, and terminate headers-plus-stalled-body at the original<=5s deadline.

### Quoted AC-payments-readiness-2

> SC-US-001-2: Given an active Telegram account with email=NULL and a valid confirmed billing contact, when two same-key requests and two different-key requests race, then one immutable intent/provider payment exists; changed recipient conflicts, no auth identity changes, and contact/price/profile changes after creation cannot change retries. Known ID uses GET after24h; unbound ambiguous intent at23h never POSTs again. Frozen return_url and complete provider bytes remain identical after APP_ORIGIN/price/profile changes. With real PG barriers and actual adapter counters: pause after intent commit or before an ambiguous retry admission, let erase commit, then resume =>0 new POST; stale unadmitted/expired generations also produce0 POST. Admission-first behavior follows NFR3, never a physical recall promise.

### Quoted AC-payments-readiness-3

> SC-US-001-3: Given success, forged origin/shop/test/metadata/amount, duplicate, unavailable provider, erased owner and fee_missing variants, when webhook/reconcile race, then only valid funded intent receives one grant and fixed first-paid decision; failures cannot poison dedup, fabricate net, shorten another period or revive an erased account. Fiscal status is independent of payment and mailbox status.

### Quoted AC-payments-readiness-4

> SC-US-003-1: Given refunds of 100 then200 minor on a1000 minor payment, duplicates/reordering/over-refund and refund-before-success, when notifications race, then total=300 and partial, no automatic revoke/full clawback; final700 yields full exactly once, stays review until a version-matching explicit resolution, and later success does not regrant.

### Quoted AC-payments-readiness-5

> SC-US-002-1: Given active-future, canceled-future, expired-active, past_due-expired, fake and unknown purchase states, when user views `/pro`, returns with an intent or the maintenance timer runs, then only an explicit eligible checkout click POSTs payment, exact intent is polled <=20 times/1.5s, expired rows allow manual repayment, and all unknown/canceled/review/receipt states use evidence-based copy. Checkout returns201 only for pending with a safe non-null redirect_url; paid/canceled/needs_review/unconfirmed return200 with redirect_url=null and their exact discriminated payment_state, never a redirect requirement on a completed purchase. Page opens/GET/renewal ticks create zero payment requests.

### Quoted AC-payments-readiness-6

> SC-US-003-2: Given partial/full review, original accrual500 and prior clawback100, when authorized owner resolves target200, then append delta=-100 once; target<100 or>500, stale digest/end, foreign owner, malformed body and unsafe multi-funded set_end fail with zero financial/access changes. Simultaneous refund/resolution/payout cannot pay contested remainder. Erasure during create/refund/resolution leaves durable contact/request/fingerprint scrubbed and no restored access. Test both account-lock orders: erase-before-admission gives0 POST; admission-first allows at most the single already-authorized attempt within its original budget, including a pause between admission and invoke; after expiry or on stale retry there is0 fresh dispatch. No result or stale process may rehydrate durable PII. Historical sums and lossless pagination remain complete.

## Weighted scoring and blocking floors

The actual rubric is additive INVEST50 (I/N/V/E/S/T weights8/8/10/8/8/8), SMART30 (S/M/A/R/T weights6/8/6/5/5), quality20 (Traceability10/Completeness10). Specific security bonus+5 is outside the base and capped100; no security penalty is suppressed. Growth+0 because acquisition/adoption is explicitly outside this feature. Mandatory monetary invariants do not remove negotiability of the story outcome; technology choices belong to architecture.

| Story | Quoted AC | INVEST I/N/V/E/S/T | INVEST /50 | SMART S/M/A/R/T | SMART /30 | Traceability /10 | Completeness /10 | Base /100 | Security | Final /100 |
|---|---|---|---:|---|---:|---:|---:|---:|---:|---:|
| US-001 durable checkout | 1,2,3 | 8/8/10/4/4/8 | 42 | 6/8/6/5/5 | 30 | 10 | 10 | 92 | +5 | 97 |
| US-002 manual repayment/status | 5 | 0/8/10/8/8/8 | 42 | 6/8/6/5/5 | 30 | 10 | 10 | 92 | +5 | 97 |
| US-003 exact refunds/review | 4,6 | 0/8/10/4/4/8 | 34 | 6/8/6/5/5 | 30 | 10 | 10 | 84 | +5 | 89 |

US-001 can be demonstrated independently against existing auth and a synthetic provider, but its schema/provider/application/UI scope and upcoming R0 source freeze justify partial estimation and provisional two-sprint Small band, rather than inventing demonstrated one-sprint delivery. US-002 depends on US-001's exact owned intent, so Independent=0; it is otherwise bounded. US-003 depends on original intent/payment/accrual evidence and crosses financial writers, so Independent=0 and Estimable/Small remain partial. These are size/estimation deductions, not blockers or a new estimate approval requirement.

The revision lifts Achievable from3 to6 for US-001/US-003: a causal, account-locked admission guarantee with bounded explicit in-flight residual is feasible without network in a transaction or impossible provider recall. All benefits are concrete. Each quoted AC has deterministic success/refusal/concurrency outcomes. Measurable includes one intent/grant/admission,23h/24h,65536bytes/5s,100+200+700/1000,100→200/500 and20polls/1500ms. Timing comes from those actual AC plus the shared15min reconcile/72h erasure context, not an invented SLA.

For each story individually, Testable=8, Completeness=10 and Traceability=10; none is zero or below50. No average is used to waive a floor or finding. Happy/error/edge/security coverage is evidenced by the quoted AC and named designs below. Coverage joins remain FR1/NFR1→AC1, FR2→AC2, FR3/NFR2→AC3, FR4→AC4, FR5→AC5, FR6/NFR3→AC6, with cross-cutting NFR1/2 applying to every relevant boundary.

## Original findings — independent closure

| Finding | Revised normative evidence | Disposition |
|---|---|---|
| V-PAY-01 blocker: erase between intent commit and first POST | FR2, NFR3, AC2/6; Pseudocode Durable checkout steps3,5–9 and Resolution/erasure step6; Architecture Dispatch admission versus erasure; Refinement both-order barrier schedule; Completion revision meaning; OpenSpec causal admission requirement | CLOSED at plan level. The actual sender must independently admit under account NO KEY UPDATE→intent/attempt, re-read active/non-scrubbed exact bytes/epoch/generation/identity/age, then commit one bounded single-use authorization. Intent commit/cached contact is no authority. Every retry re-admits. |
| V-PAY-02 medium: completed response and full frozen request incomplete | FR2/AC2/5; Pseudocode CheckoutResult and Durable checkout steps3/4/9; Architecture HTTP boundary; OpenSpec frozen checkout/completed result | CLOSED at plan level. HTTP201 pending has safe non-null redirect; HTTP200 paid/canceled/needs_review/unconfirmed has null URL and exact shared fields. Complete versioned provider UTF-8 bytes include validated return_url, frozen once from APP_ORIGIN+intent, not Host/client. Later origin/offer/profile/serializer changes cannot rebuild POST bytes/key. |
| V-PAY-03 medium: inherited response.text()/character cap | NFR1/AC1; Pseudocode bounded body reader; Architecture HTTP boundary; Refinement transport/mutation cases; OpenSpec byte-capped requirement | CLOSED at plan level. Count raw Uint8Array bytes before append/decode, reject>65536 with cancel+abort, one monotonic<=5s deadline through admission/fetch/body, fatal UTF-8/JSON after complete bounded read. Content-Length never grants allowance; no reset at headers/chunks. |

### Why V-PAY-01 is closed, including its limit

The original falsifying schedule is now explicit: commit intent, pause sender before final admission, commit erase, resume sender. Both admission and erase serialize on the same account row. Erase changes epoch, cancels unadmitted/retry claims and scrubs durable contact/provider bytes/fingerprint in its transaction. The sender's fresh transaction then refuses active/epoch/snapshot checks and returns no token:0POST. Old input or a queued claim cannot bypass that transaction. Concurrent same-key dispatch is restricted by generation/one-live-admission slot; consumed/expired tokens cannot be reconstructed from a durable admitted row after restart.

The opposite order is expressly different. If valid admission commits before erase, one already authorized local attempt may physically start or finish after erase, only within its unchanged original<=5s monotonic budget. That is a documented residual, including a pause between admission and invoke; it is not silently described as physical no-POST-after-erase or global cancellation. The token can be consumed once, cannot be extended/reused/reconstructed, and an expired or stale unadmitted/retry generation must produce0fresh POST. Erasure never waits for provider network, and late responses cannot reload or persist scrubbed contact, grant access, or attach tombstones to another account. Remote processing/data already sent cannot be recalled or promised erased. This precisely chooses the feasible authorization guarantee requested by the initial finding; it does not waive it.

Admission wait/SQL/client cancellation consumes the same local deadline. A lost/ambiguous commit result cannot mint/reconstruct a usable token; future implementation must honor the already specified token-only adapter boundary. Persisted generation/epoch is financial/authorization evidence, not a persisted recipient copy. Store-only request scrubbing therefore remains meaningful while an earlier admitted ephemeral request has its documented short residual. No new global network mutex is assumed.

No new blocker/high finding was established in this revision. Remaining execution risks are required implementation/review/QE tests below; the plan does not claim their success.

## Revised BDD designs — future, not executed

### SC-US-001-1 — Explicit fiscal profile and bounded raw-byte provider transport

Given a synthetic complete Yoo profile1/service/full_payment, explicit shop/test identity and confirmed contact, when the actual adapter serializes the frozen one-item request, then exact RUB sum/customer/profile/internet=true are present and tax_system_code/timezone absent. Given each missing/empty/invalid fiscal input or VAT2/unsupported prepayment/third-party branch, then refuse before POST; fake remains visibly simulation. Given absent/false Content-Length and chunked/multibyte bytes>65536, then cancel/abort at the actual byte boundary before decode; given invalid UTF-8/non-JSON/redirect or headers then stalled body, then unavailable/unknown under the original5s budget without claiming no charge. Include<=65536 valid control, bounded mailbox syntax/description/amount and zero receipt/credential logs.

### SC-US-001-2 — Immutable Telegram checkout, exact bytes and sender admission

Given active Telegram email=NULL and a confirmed billing email, when same-key requests race, then one intent/provider identity and frozen request; different-key race yields one open intent and owned pending conflict. Given changed contact/body, then409; given later APP_ORIGIN/price/profile/serializer changes, retry bytes/return_url/key remain identical. Given known provider ID after24h, then only GET; ambiguous unbound intent at23h requires review and0POST. Given intent commit or ambiguous retry paused before admission and erase commits first, then resume gives0POST and scrubbed durable storage. Given stale queued/superseded generation, reused/expired token or process restart with admitted row, then no reconstructed authority and0fresh POST. Given admission first and pause within deadline, at most its one residual POST; beyond deadline0POST. Actual transport counters and real PG barriers are mandatory.

### SC-US-001-3 — Verified exact intent application and replay isolation

Given correct verified funded intent, when webhook/reconcile race, then one payment/entitlement/accrual decision and immutable migration019 first-paid result. Given forged origin/shop/test/metadata/amount, then no grant and no poisoned dedup. Given provider503 then a genuine retry, then no prior claim blocks the valid event. Given fee_missing, then payment may succeed but net/commission stay unknown/held. Given erased owner/held/full-refunded purchase, then no new access/contact; given receipt unknown/pending/canceled, then exact independent fiscal state and no mailbox-delivery assertion. Include crossed partner-account FK/lock race and identical provider IDs in different identities.

### SC-US-003-1 — Exact cumulative partial/full refunds in either order

Given1000minor gross, when distinct refunds100and200 race with duplicates/reordering, then immutable sum300/partial and unchanged existing entitlement/accrual. Given final700, then full and reopened digest once without automatic expiry/full clawback. Given overrefund or same ID changed payment/amount, then refusal/rollback preserves old facts. Given refund before success, then establish verified original held/unfulfilled and immutable first-paid decision, retain exact refunds, grant/accrue nothing until bounded review. Later success cannot bypass review/full refund. New refund after resolution reopens hold; replay of the old resolution cannot clear it.

### SC-US-002-1 — Manual repayment, discriminated result and exact intent return

Given active/canceled paid-until in future, explicit checkout returns already_subscribed; expired-active/past_due-expired permits manual repayment. Page open/status GET/maintenance tick creates0payments. Known pending with safe URL returns201; paid/canceled/needs_review/unconfirmed returns200+null URL, and missing URL never invents success or a redirect. Provider timeout503 remains unknown; UI retains the same key and never automatically starts another key. A returned intent is not proven paid by a different purchase/account subscription. Poll<=20 at1500ms then stop; account switch/unmount aborts stale display. Fake is simulation, receipt registration independent and unknown copy makes no charge/refund/delivery promise.

### SC-US-003-2 — Versioned resolution, affected hold and causal erasure races

Given original accrual500/prior clawback100/current digest, when owner targets200, then append-100 and immutable audit once. Same key/hash returns its old receipt only; different hash, stale digest/end, target<100/>500, malformed or foreign owner results in409/422/404 and zero mutation. `set_end` needs linked already-granted single funding and start<new_end<=expected current end; preserve cannot shorten unrelated periods. Partial held preserve grants frozen period/accrual once; full unfulfilled grants nothing. Refund/resolution/payout share partner lock and correct remainder formula, so500−100 leaves400balance/400hold/0payable rather than-100. No whole-partner freeze/negative outgoing payment. Ledger/hold read snapshot and>200row/microsecond history remain complete. Both erase/admission lock orders, in-flight body, expired/reused token and stale retry cases must show no durable contact/fingerprint/access restoration and no new post-erase admission, with only the declared prior-admission residual.

### Required dispatch/erasure schedule matrix

| Barrier order / input | Pass condition |
|---|---|
| Intent commits; erase commits before sender admission |0POST; admission refused; no durable contact/request/fingerprint |
| Ambiguous same-key retry queued; erase wins admission lock |0fresh POST; epoch/generation check rejects cached input |
| Admission commits; erase commits; invoke resumes within original budget | At most one earlier-authorized attempt; no new generation, grant, redirect or durable PII restoration |
| Admission commits; pause past original deadline |0POST on resume; no lease/timer/token extension |
| Stale unadmitted/superseded generation, consumed/expired token or restart |0POST from that claim/token; erased account cannot re-admit |
| Already invoked request; erase while headers/body in flight | Original local deadline/abort applies; remote processing cannot be recalled; only non-PII tombstone afterward |

All rows require real PG barriers and actual adapter counts/bytes, including the post-admission/pre-invoke pause. A source regex, domain mock, uncontented Promise.all or a planned test title does not prove them. Mutation removal of admission/epoch/generation/expiry must produce a behavioral red followed by restored green.

## Mandatory security BDD

| Scenario | Given / When / Then | Coverage |
|---|---|---|
| SEC-AUTH-BYPASS | Given anonymous/forged cookie/inactive or non-owner actor, when checkout/status/review is called with another account's ID, then401/404 and no contact/intent/provider POST/grant/resolution. Session-reset-required remains checked recovery, never a new auth lock mutation. A cookie-free callback still needs origin+remote verification. | SC-US-001-2/3, SC-US-002-1, SC-US-003-1/2 |
| SEC-INJECTION | Given SQL/XSS/CRLF, malformed UUID/cursor/email/evidence_ref, extra JSON properties or unsafe money, when each input boundary is reached, then reject before claim or handle parameterized closed text, never execute/render HTML or log receipt payload. Client cannot set price/return_url/profile. | all SC |
| SEC-CROSS-TENANT | GivenA/B accounts and foreign shop/test-live identity collisions, whenA requestsB's intent/review or a foreign callback suppliesA's metadata, then404/verification refusal and no foreign balance/contact/access change; erased tombstone never attaches toB. | SC-US-001-2/3, SC-US-003-1/2, SC-US-002-1 |
| SEC-RATE-BEFORE-PARSE | Given exhausted configured read/mutate IP-prefix budget, when malformed JSON/guessed UUID requests arrive, then429 with Retry-After/RateLimit headers before parse/provider work; below-limit valid owner control still works. No invented login lockout policy. | all HTTP SC; checkout/review specifically |
| SEC-CSRF-CACHE | Given authenticated cookie and hostile Origin/cross-site mutation, then same-origin refusal before mutation; private success/error/status/review responses stay no-store and SW excludes them across account changes/offline cache. No permissive CORS. | SC-US-001-2/3, SC-US-003-2, SC-US-002-1 |
| SEC-TRANSPORT-LOG | Given redirect/arbitrary API-base/unsafe URL/untrusted forwarded source chain/oversized or stalled body/provider error, then fixed HTTPS origin, trusted source path, byte/deadline limits and closed unknown outcome; logs contain no Authorization/contact/snapshot/raw body or confirmation query. A token must be fresh/admitted/unexpired/single-use before adapter POST. | SC-US-001-1/2/3, SC-US-003-1/2 |

## Preserved financial and compatibility conclusions

- Exact immutable provider/environment/shop/order/amount/RUB plus frozen receipt/period/request snapshot, conditional ID binding, GET-known-ID recovery and23h stop remain feasible. Legacy unknown identity safely refuses; no backfill/adoption/regrant guessing.
- Remote origin/status/shop/test verification precedes transactional dedup and writes; failures roll back without poisoning genuine retry. Amount mismatch grants0; fee unknown never becomes zero. Entitlement marker and first-paid019 fixed/none/legacy_unresolved survive out-of-order success/refund/reconcile. Insert verified payment before its immediate first-paid payment FK while holding account lock.
- Exact refund IDs/sums≤gross and partial/full classification remain distinct from manual access/commission decisions. Version digest/end/idempotency and cumulative clawback≤original accrual prevent stale/double/unbounded correction. Multi-funded rights cannot be arbitrarily shortened; full unfulfilled never grants. Existing50%net/individual rates/hold/calendar remain unchanged.
- Account NO KEY UPDATE→intent/payment→sorted partner→subscription→audit, erasure budget→account, and partner-only payout with no wait back to account prevent the named cross-account FK cycles if implemented consistently. No external network in SQL transaction. Refund/resolution/accrual/payout share the partner lock; CSV/earnings need a single consistent ledger/hold cutoff snapshot and preserve historical totals/lossless cursor. A refund arriving after payout commit cannot retroactively prevent it.
- Manual repayment only; remove every background renewal-create/saved-method path, retain bounded GET reconciliation. Receipt email is user-confirmed unverified billing contact, supports Telegram email=NULL and is never login/recovery/merge. Registration verification stays separate. Local durable contact/request/fingerprint scrub and no late grant/reattachment remain mandatory within existing72h photo erasure pipeline.
-022 additive migration must preserve old ledger/provenance/first-paid and safe legacy uniqueness;021 belongs to PWA. Release fake/disabled with monetary writer quiescence, preserve audit on rollback, and never run old blanket applyRefund/renewal code against new history. No new SDK/service/orchestrator or tariff/licence work.

## Primary-source verification and fiscal decisions

Independent public documentation review/download from the initial validation occurred2026-12-09 and remains the same-day primary evidence for unchanged provider semantics. The independent OpenAPI copy was rehashed on this revalidation: SHA256cf712568e17c3b06d2c858d2601cf4f74e8600a52b7c708a2b3bfcdf52fc650e, matching author source. No merchant authentication, keys or provider transaction endpoints were used. This is technical source verification, not legal/tax certification.

[Fiscal values](https://yookassa.ru/developers/payment-acceptance/receipts/54fz/yoomoney/parameters-values) distinguishes VAT1(no VAT) from VAT2(0%) and supports service/full_payment. [Receipt payments](https://yookassa.ru/developers/payment-acceptance/receipts/54fz/yoomoney/payments) separates receipt_registration from payment. [Official OpenAPI](https://yookassa.ru/developers/api/yookassa-openapi-specification.yaml) says Yoo ignores tax_system_code, internet is boolean and timezone applies to marked goods, so the selected online service profile omits tax-system/timezone and sends internet=true. No tax regime is inferred.

[Interaction format](https://yookassa.ru/developers/using-api/interaction-format) limits idempotency to24h, makes GET idempotent and does not treat HTTP500 as proof of failure. [Notifications](https://yookassa.ru/developers/using-api/webhooks) supports fetched-status/source-IP verification; no invented Yoo HMAC requirement. [Refunds](https://yookassa.ru/developers/payment-acceptance/after-the-payment/refunds), [refund receipts](https://yookassa.ru/developers/payment-acceptance/receipts/54fz/yoomoney/refunds) and [Yoo receipts](https://yookassa.ru/developers/payment-acceptance/receipts/54fz/yoomoney/basics) support exact partial/full events and independent fiscal/merchant enablement.

Read-only donor pin d35c15bdbf3f01e4188d4a7494f06bc021b38906 and its actual confirmation/serializer were inspected in the initial review. Owner's9Dec selection of Yoo receipts and those documented1/service/full_payment values remains closed; no donor secret/current private runtime claim and no repeated VAT/tax permission question. Tarelka-specific merchant keys/fiscalization/callback/actual registration remain separate activation evidence, not a disabled-code validation blocker.

## Adversarial review and actual checks

C1 no new service/SDK/orchestrator pattern; C2 dispatch residual and body budget now explicit; C3 falsifying real PG/actual transport/mutation cases cover the original counterexample; C4 no speculative recurring/reminder/prepayment abstraction; C5 no hidden fiscal/contact-identity policy; C6 discriminated response/frozen bytes now align P3/P4; C7 scope remains justified by actual money/refund defects; C8 actual sender admission/erasure schedules are executable. No additional actionable plan blocker was found. This is this reviewer's disposition of the challenge questions, not a claim that the generated dz panel independently ran.

Fresh regular-copy scoped manifest/checker logs, OpenSpec strict, dz static and diff outcomes are recorded in the accompanying private revalidation receipt. The immutable pipeline checker validates traceability/revision/scenario artifacts, not financial correctness. Scoped success does not waive unrelated historical global report debt. Archive and current report have distinct revision meaning; only current validation-report.md is the new SHA's live Phase2 artifact.

## Future gates and permitted next step

1. Root may consume this READY contract and proceed to R0 freezing latest integrated main, then implementation under exclusive P1/P2/P3/P4/integration ownership. Reassess actual source deltas including session_reset_required and dependency patches; old ede56e0 is only the audit baseline. No implementation was performed in this review.
2. Prove real PG admission/erase and monetary races with barriers, actual adapter byte/body/request counters,201/200/null redirect browser flows, exact frozen body across config changes, migration old-ledger hashes, immutable first-paid/cross-account FK and held-payout/CSV snapshots, erasure, mutation red/restored-green and required full unit/integration/typecheck/lint/build/seam checks. Missing object-store fixture stays explicitly unverified rather than passed.
3. Independent final code/security review and QE on final integrated commit; preview mobile/desktop payment/contact/refund-review states. Generated challenge briefs and static checks cannot replace them.
4. Release fake/externally disabled first. Actual Tarelka-specific keys/explicit test-vs-live, read-only merchant/fiscal enablement, canonical callback/proxy, retention/manual refund procedure and separately authorized actual receipt registration evidence gate activation. No real purchase/refund/payout/deployment or native permission action is authorized by this report. Provider fiscal registration never proves mailbox delivery.
