# Payments readiness — refinement and verification contract

## Clarifications and operational decisions

Billing recipient is explicitly user-declared, unverified. The form confirms address before creating intent; no second account, auth change or mail delivery dependency is introduced. Owner selected Yoo receipts and reuse of actual Clipmkr fiscal settings: VAT1/service/full_payment. This does not select a tax-system number or borrow merchant identity. Malformed profile fails before create; fake remains visibly fake. Account verification for new registration remains unchanged.

Existing active-but-expired subscription is eligible for manual repayment; active-future/canceled-future is not. Pending original intents have stable snapshots and one open checkout per account. Unknown legacy rows block replay/automatic adoption; no history backfill. Return view cannot treat another successful purchase or account status as the current purchase's proof. Network timeout is unknown, never a no-charge promise. Checkout201 pending has non-null redirect_url;200 paid/canceled/needs_review/unconfirmed has null URL. Full provider request bytes and validated return_url are frozen at intent creation, including across APP_ORIGIN changes. Intent creation/cached snapshot never authorizes dispatch; fresh account-locked sender admission is required for every POST/retry.

Refund review is deliberately manual, with exact partial/full evidence and a bounded audited decision. Target cumulative clawback comes from owner review of actual fees/net/contract, not an invented ratio or a changed commission rate. Single-funded set_end guard protects unrelated paid periods. A multi-funded correction remains separate explicit work; preserve still resolves commission review with no rights shortening. In refund-before-success, review preserve may grant once for a partially refunded unfulfilled purchase; full unfulfilled grants nothing. Unknown fee prevents new accrual; target must then0 unless original accrual exists. Later fee recovery needs separate validated evidence, never assumed zero.

Provider refund initiation is outside product: operator follows YooKassa fiscal requirements and stores an evidence_ref. Local “resolved” records a decision about access/ledger, not delivery/fiscal success or a provider money transfer. Full refund receipt may reuse original request, partial requires receipt data at initiation per primary docs. An unresolved/canceled/pending fiscal receipt is an operational incident; never submit a second receipt blindly.

## Test Cases / Criterion scenarios

All rows below are prospective tests, not executed results. Reuse existing payment/provider/partner test files where ownership permits; add focused files named here for new behavior.

| Criterion | Named scenario | Test file / behavioral assertions | Layer |
|---|---|---|---|
| AC-payments-readiness-1 | SC-US-001-1 | tests/unit/payments-readiness-config.test.ts — absent/empty/invalid fiscal fields, VAT1vs2, unsupported scenario, exact request sum, no PII logs, fake label; cap raw-byte stream at65536 and one5s header/body deadline with false/absent Content-Length, chunked/multibyte overflow, stalled body, redirect/non-JSON/invalid UTF-8 | unit + actual adapter HTTP capture |
| AC-payments-readiness-2 | SC-US-001-2 | tests/integration/payments-readiness-checkout.test.ts — TG emailNULL, same/different keys, changed APP_ORIGIN/price/contact/profile with byte-identical frozen request, known ID after24h, ambiguous23h, rollback, exact201/200/null-URL variants, auth no mutation; erase-first pre-admission0POST and stale/retry barriers below | real PG concurrency + fixed transport |
| AC-payments-readiness-3 | SC-US-001-3 | tests/integration/payments-readiness-application.test.ts — forged origin/test/shop/intent/gross, provider503 then retry, success+reconcile race, wrong amount0grants, fee missing0commission, unknown legacy, fixed/none and cross-partner locks, exact status ownership | real PG + transport |
| AC-payments-readiness-4 | SC-US-003-1 | tests/concurrency/payments-readiness-refunds.test.ts — partial100+200/1000, distinct IDs+duplicates,700final, opposite arrival orders, conflicting ID body, overrefund transaction rollback, full success replay | real PG barriers/races |
| AC-payments-readiness-5 | SC-US-002-1 | tests/browser/payments-readiness.test.ts — mobile375/desktop1280, billing contact edit/confirm, active/canceled future vs expired, real page/timer zeroPOST, exact return intent, account switch,20poll bound, fake/unknown text | browser network + API integration |
| AC-payments-readiness-6 | SC-US-003-2 | tests/concurrency/payments-readiness-review.test.ts — targets100→200, repeat/changed key, stale digest/end, full/partial before success, multi-funded end refuse, noowner404, payout/refund/resolution interleavings, both admission/erase lock orders, stale queued/expired generation+ambiguous retry0newPOST, durable PII scrub, holds not double-counting negatives | real PG + HTTP + browser review |

## Dispatch/erase falsifying schedule (future, not executed)

Use real PG account row lock barriers and actual adapter transport counters, not a mocked domain method or Promise.all alone. No network while SQL TX is held.

| Order / paused point | Required result |
|---|---|
| Intent commits; pause before sender admission; erase commits; resume sender | locked active/non-scrubbed epoch check refuses;0 provider POST; durable request/contact/fingerprint remain scrubbed |
| Ambiguous same-key retry queued/paused; erase commits before final admission | queued claim canceled, epoch changed;0 fresh dispatch; cached input cannot authorize a send |
| Final sender admission commits first; pause before physical invoke; erase commits; resume within original remaining5s | at most that single pre-erase authorized POST, explicitly allowed causal residual; no new generation, grant, redirect or durable PII restoration |
| Admission first; pause before invoke beyond original monotonic deadline |0 POST after resume; no lease renewal/token reconstruction to extend the deadline |
| Process holds cached intent/queued claim with stale epoch or superseded generation, or reuses consumed/expired token |0 POST; only a new locked admission could authorize, and erased account refuses it |
| Request already invoked; erase commits while response body/network is in flight | bounded local abort/deadline; external request cannot be recalled; only non-PII financial evidence afterward,0 restored entitlement/contact |

The guarantee excludes new admission after erase, not physical transmission from a still-valid earlier authorization. No globally shared network mutex or cross-process abort mechanism is assumed. Admission-first residual is limited to the single existing attempt and original budget; provider may still process already transmitted bytes later. Assert both admission row/generation and transport bytes/count, not just absence of local entitlement.

## Required negative and mutation controls

- Drop receipt snapshot or rebuild from mutable current config → request-capture/retry test red; restore green.
- Remove23h stop → simulated25h timeout retry POST counter red; known provider ID GET-only remains green.
- Accept webhook test/shop mismatch or claim event before verification → forged-then-genuine test red; restore green.
- Grant subscription before amount/dedup/held check → concurrency wrong-amount/full-refund replay red; restore green.
- Reintroduce old applyRefund unconditional expiry/full clawback → partial100/1000 test red; restore green.
- Remove partner hold recheck or lock → barrier-controlled payout/refund race red; restore green.
- Remove fresh account-locked sender admission/epoch or generation checks → erase-first paused after intent commit and stale retry produce POST and test red; restore green.
- Permit expired/reused admitted token or reconstruct it from persisted row → paused post-admission/pre-invoke beyond original5s and stale-generation tests red; restore green.
- Remove snapshot scrub/active recheck → delayed provider callback vs erase red; restore green.
- Rebuild return_url/body from new APP_ORIGIN/profile or require redirect on paid/canceled → exact wire capture/CheckoutResult tests red; restore green.
- Use response.text()/character count, ignore body deadline or trust short Content-Length → chunked multibyte overflow/stalled-body tests red; restore green.
- Return generic subscription success or “not charged” on timeout → browser exact-intent/unknown state red; restore green.

Mutations run on a scratch copy; parse/load failures do not count as behavioral red. Record exact commands/status and restored-green result. Source regex alone does not establish financial concurrency.

## Fixture and integration environment

No internet in application tests and no real payment, refund, payout, email or fiscal submission. Provider fixture uses actual Yoo adapter HTTP transport with synthetic credentials/merchant IDs, raw request capture and strict status/receipt/refund responses; a mocked domain method is insufficient for receipt serialization. Native HTTPS or injected transport must preserve production fixed-origin/redirect/timeout validation. Runtime network base must not be configurable to arbitrary origins. PostgreSQL is real, isolated from production, migrations fully applied with correct app role. Barrier/latch coordinates actual concurrent transactions and verifies no deadlock/duplicate; Promise.all with no contention proof is insufficient.

Run schema upgrades against synthetic pre022 financial fixtures with known fake/test/unknown/conflicting rows, hash old ledger before/after, ensure no historical accrual/payments rewriting and no changed first-paid decisions. Verify complete old partner earnings totals (>200 entries) and microsecond keyset order unchanged. Existing free quota/email/erasure/integration suites run after integration. For transport, test full fetch+body deadline rather than a timer only around headers; request capture uses the actual adapter, body reader sees raw-byte chunks and invalid UTF-8. Old MinIO fixture was not available to PLAN: no object-store test is claimed; local SQL contact scrub and existing photo deletion evidence are distinct.

## Edge cases and residual limits

- Provider ID collision across shops/environment, legacy unknown and changed selected merchant never silently bind.
- Timeout after provider create but before ID save: same request/key safe only within budget; after23h review. Remote idempotency24h does not guarantee local exactly-once forever.
- A valid receipt request can still be canceled/pending. Keep unknown/pending/canceled visible and alert owner after operational deadline; provider docs advise support on canceled or pending beyond3days. Do not retry createPayment to repair a receipt.
- New refund after review changes digest; replay old review idempotency key returns its immutable receipt only, does not clear new hold.
- Resolution delta0 still records audit; already-paid partner can become indebted, never negative outgoing payout.
- Erased account durable storage retains only financial evidence under owner policy. A single admission committed earlier may hold/send already authorized bytes within its original budget; it cannot rehydrate storage, acquire another admission, extend its token or restore access. Provider may retain/process data already sent; app cannot promise external recall/erasure. No sensitive recipient in audit/evidence_ref/URLs.
- Non-cooperating external refund after payout commit cannot retroactively prevent that payout. The lock proves local serialization only.
- Any failed/inconclusive/unavailable check is not pass. Source review/tool brief is not runtime QE or a real purchase.

## Author validation boundary

Requirements carry quoted measurable AC and named SC/algorithms above. This document supplies testability artifacts, not independent INVEST/SMART scores. Fresh reviewer must produce validation-report.md on exact specification SHA with criterion completeness/security/traceability floors. After implementation fresh code/security review and independent QE remain mandatory.
