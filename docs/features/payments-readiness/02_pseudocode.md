# Payments readiness — algorithms

Prospective contract. Source role: `01_specification.md`. Six procedures cover all declared keys; code/test execution is not asserted.

## Data Structures

All entities have id: UUID and created_at: Timestamp; legacy provider IDs remain text.

- PaymentIdentity: provider=fake|yookassa, environment=fake|test|live|unknown, merchant_id nullable only for fake/unknown; exact tuple is immutable.
- account: additive payment_dispatch_epoch>=0; erase_all increments it under existing budget/account locks.
- payment_intent: existing fields plus identity, provider_payment_id, frozen period_days, receipt_snapshot JSON, immutable return_url and provider_request_version/provider_request_bytes (complete POST body UTF-8, including amount/capture/confirmation/description/metadata/receipt), request_fingerprint (sensitive digest, scrubbed on erase), first_dispatch_at, next_attempt_generation and failure_reason. Unknown legacy fields remain unknown. Current APP_ORIGIN/price/profile/serializer cannot rebuild retry bytes. One new known-provenance created intent per account.
- payment_dispatch_attempt: id:UUID, intent_id, account_epoch, monotonically increasing generation, state=queued|admitted|finished|canceled, admitted_at, expires_at, terminal_outcome. Unique(intent_id,generation), at most one non-expired admitted slot per intent. Contains no recipient/body copy. Queued rows are not authority to send. Only the actual sender's final admission TX can return an ephemeral single-use request/budget token; a persisted admitted row or cached intent alone cannot reconstruct a token after restart. Erase cancels queued/not-yet-admitted attempts and increments epoch; already admitted rows retain their historical causal fact, never authorize a new retry.
- payment: identity, intent_id, existing gross/fee/net with nullable unknown fee/net, fulfillment_state=unfulfilled|granted|blocked, refund_state=none|partial|full, refund_total_minor, review_reason, receipt_registration=unknown|pending|succeeded|canceled. Preserve gross/net historical values; new unknown fee/net must not be zero.
- payment_refund: identity, provider_refund_id, payment_id, amount_minor>0, refunded_at, receipt_registration. Unique identity+provider_refund_id; immutable. Financial tombstones may unlink account, never reattach erased ownership.
- refund_resolution: payment_id, refund_version digest, idempotency_key, canonical_request_hash, target_clawback_minor, previous_target, entitlement_action, expected_end, new_end, actor/account audit ID, evidence_ref, resolved_at; unique(payment_id,idempotency_key). commission_entry gains nullable resolution_id unique for each new delta; retain legacy single clawback uniqueness for resolution_id=NULL.

### Algorithm: Fiscal profile and snapshot

REQUIREMENT: `FR-payments-readiness-1`
REQUIREMENT: `NFR-payments-readiness-1`
REQUIREMENT: `AC-payments-readiness-1`

REALISES: SC-US-001-1
INPUT: raw external config, mode, owner fiscal confirmation, authenticated user's billing email, code-owned offer.
OUTPUT: validated profile/snapshot or named unavailable/invalid refusal.
STEPS:
1. IF mode=fake RETURN synthetic identity/profile; never external readiness. ELSE validate explicit shop/secret/test and supported fiscal solution/scenario.
2. Validate every required profile field against code-owned enum and constraints, selected Yoo receipt profile VAT1/service/full_payment (the broader current API VAT enum1..12 is not an implicit approved alternative). `tax_system_code` is deliberately omitted by this versioned Yoo profile, not derived as a tax-system number. IF unsupported/prepayment RETURN fiscal_configuration_unavailable.
3. Validate billing email string max254 bytes, conventional ASCII mailbox/domain syntax, no CR/LF/whitespace, normalized only by documented trim/domain-lowercase rules (never lower local part or use it for identity). Recipient is user-declared, unverified billing contact.
4. Construct quantity=1, RUB exact-decimal item sum=price, bounded UTF-8 description<=128 characters, internet=true for this online service; omit timezone because no marked goods and omit tax_system_code for Yoo receipts. RETURN immutable versioned snapshot and canonical-request SHA256; never log snapshot.
COMPLEXITY: O(length of bounded inputs).

### Algorithm: Durable checkout

REQUIREMENT: `FR-payments-readiness-2`
REQUIREMENT: `AC-payments-readiness-2`

REALISES: SC-US-001-2
INPUT: session, same-origin request, closed key/contact body.
OUTPUT: discriminated owned CheckoutResult (API Contracts), or closed error; no redirect is required for completed states.
STEPS:
1. Apply rate limit before parsing; authenticate active account, validate JSON <=4KiB, exact fields/key/contact (ASCII email local-part1..64/domain labels1..63, no leading/trailing/consecutive local dots; domain lowercased, local case preserved). Begin transaction; lock account NO KEY UPDATE; recheck active status.
2. Find same-key intent first. IF matching fingerprint reuse metadata only (not dispatch authority); IF changed request RETURN409 idempotency_conflict. ELSE IF valid paid-until>now RETURN409 already_subscribed; IF unknown legacy/unresolved create exists RETURN409 payment_reconciliation_required; IF another open new intent exists RETURN409 intent_pending with own ID.
3. For a new intent atomically insert snapshot/new-open row and complete versioned provider body bytes: freeze return_url once from validated APP_ORIGIN + `/pro/return?intent=<intent UUID>`; include exact amount/capture/confirmation/description/order metadata/receipt. Commit. Return only intent reference/identity/status to caller; any input/cached receipt is not a right to send. No provider work inside transaction.
4. IF frozen identity differs from selected provider RETURN409 payment_identity_conflict. IF linked provider ID exists GET it, verify using Algorithm3, return existing pending CheckoutResult or exact completed state. Do not POST again. Pending without confirmation URL is unconfirmed; never invent a URL.
5. Before any unbound POST (first or retry), the actual sender starts an unextendable <=5s monotonic budget and opens a fresh short admission TX with lock_timeout/statement_timeout and client cancellation capped by its remaining budget: account NO KEY UPDATE FIRST, then intent/attempt. Re-read account active status, current account epoch, unsanitized/non-null frozen bytes/fingerprint, same selected identity, attempt generation, absent provider ID, unresolved status, and original created/first-dispatch age<23h. A queued/stale reference must match epoch/generation and not be canceled. Reject before transport if any check fails. Expired prior admission may be marked finished/unknown, but never renewed or reused; an existing live admission prevents a second admission.
6. In that TX atomically claim next unique attempt generation/one admission slot, set first_dispatch_at once (retry cannot move it), mark admitted and record expires_at no later than its remaining original5s budget. Return only to this actual sender an ephemeral single-use token with bytes re-read from this TX and local monotonic deadline; commit is the causal authorization linearization point. Recheck budget before commit; a spent budget rolls back admission. No network occurs in TX.
7. After commit, consume the token once, check its unchanged generation and local unexpired/uncanceled token state immediately before invoking adapter transport with exactly its frozen bytes and intent UUID idempotence key. No asynchronous queued job, restart or retry may reconstruct/reuse this token; a stale queued/generation request returns to step5, which revalidates persistent epoch/status. IF deadline expired/claim never admitted RETURN without POST. Erase may commit after admission and before this invoke; that one causal pre-erase authorization is the explicitly permitted residual, not an unlocked second-read exclusion guarantee. No new admission/retry can follow erased status.
8. Fetch plus capped byte-stream body use the same remaining monotonic budget; abort/cancel on deadline/overflow/non-JSON/redirect. A timeout after invocation is unknown and cannot prove no payment. Mark attempt terminal best-effort without extending authority; an ambiguous retry may only obtain a new step5 admission within the original23h window. Never reuse cached contact from steps1–3 as provider input.
9. Validate response identity/order/amount. Conditional provider ID bind accepts same ID and refuses a different ID. Under fresh account/intent locks, an erased/scrubbed result records only linked non-PII financial evidence, emits no confirmation URL and grants nothing. Otherwise return201 pending with safe URL;200 paid/canceled/needs_review/unconfirmed with null URL, using API discriminants. Succeeded/canceled does not require confirmation_url.
COMPLEXITY: O(log intents), one bounded provider call per admitted attempt; durable uniqueness + provider idempotence establish monetary dedup.

### Algorithm: Verified application and reconciliation

REQUIREMENT: `FR-payments-readiness-3`
REQUIREMENT: `NFR-payments-readiness-2`
REQUIREMENT: `AC-payments-readiness-3`

REALISES: SC-US-001-3
INPUT: webhook raw<=64KiB with trusted proxy client source, or known intent/provider ID from bounded reconcile; API-fetched payment.
OUTPUT: applied|duplicate|needs_review|ignored|unavailable and exact owned status.
STEPS:
1. Verify provider/source IP before parse/remote call. Validate event/IDs, GET payment (refund GET then original payment), strict normalize including recipient shop/test/order/amount/currency. Unknown receipt status maps unknown; never success by missing field.
2. Match immutable identity and order to intent/payment; mismatch refuses before event claim. For reconcile synthesize same object event key as webhook. Remote calls complete before transaction.
3. Lock account NO KEY UPDATE, intent, payment in that order. Recheck account active; erasing/erased may record already-linked financial tombstone but never grant/store contact. Claim unique provider identity+event kind/object ID atomically. A DB failure throws/rolls back claim.
4. Lock first-paid immutable decision through existing migration019 helper for the first verified original success; never replace fixed/none/legacy_unresolved. IF payment already exists do not extend/reaccrue; still merge newer independently verified receipt status without overwriting succeeded with pending.
5. Amount mismatch => blocked fulfillment/review, no entitlement/accrual. Otherwise create payment with snapshot relation; IF outstanding refund review RETURN held. ELSE grant frozen period once under unique intent/payment fulfillment marker, preserving existing paid end. Unknown fee/net => no commission, fee_missing review only; otherwise existing net/rate/hold accrual exactly once. No fabricated zero fee/net.
6. Reconcile tick selects <=20 known pending/receipt-pending IDs with bounded keyset and no network while locked; <=4 calls in flight, >=15min interval. Canceled payment marks intent failed/provider_canceled and releases open slot. Timeout keeps unknown; an unbound ambiguous create is review only. GET-owned status reads no-store and never trusts another account's intent or active subscription as proof.
COMPLEXITY: O(log payments) per event; O(batch<=20).

### Algorithm: Exact refund ingestion

REQUIREMENT: `FR-payments-readiness-4`
REQUIREMENT: `AC-payments-readiness-4`

REALISES: SC-US-003-1
INPUT: verified original payment and refund from Algorithm3.
OUTPUT: deduplicated exact refund and held review state.
STEPS:
1. Resolve intent/ownership using existing bound payment first, metadata only for a new proven record. Account lock precedes intent/payment; if partner exists lock partner before touching contested commission state (order in Architecture). Verify original gross and immutable identity.
2. IF payment missing insert verified original as unfulfilled/review, set first-paid decision using verified original success but grant/accrue nothing. Never manufacture receipt/recipient snapshot for legacy unknown intent.
3. Claim event and unique refund ID in same transaction. Same ID with different amount/payment is verification_conflict, not a second refund. Sum distinct immutable refunds under payment lock. IF total>gross throw/rollback; never clamp.
4. Update partial/full classification based solely on sum, needs_review=true, clear current resolved version by new refund digest. Partial retains succeeded status; full uses refunded. Neither changes subscription, entitlement marker or commission rows. Hold only remaining positive affected accrual for payout.
5. Commit; notification if used is in-app after commit with review wording, never “full refund” for partial. Success replay cannot grant/accrue a held/refunded payment; resolved partial grants only through explicit resolution once.
COMPLEXITY: O(number of this payment's refunds); provider bounds are not assumed as local constraints.

### Algorithm: Manual renewal and purchase view

REQUIREMENT: `FR-payments-readiness-5`
REQUIREMENT: `AC-payments-readiness-5`

REALISES: SC-US-002-1
INPUT: current paid-until, owned intent snapshot, provider mode.
OUTPUT: renewal CTA, exact purchase state, zero background create calls.
STEPS:
1. Remove renewal create worker registration; maintenance only reconciles known IDs/expires effective access by timestamp. No background POST/payment_method_id/save_payment_method path remains.
2. Compute paid access from existing active/canceled paid interval and now, not status label alone. If paid_until<=now allow explicit new checkout under Algorithm2 (including expired active rows). Manual CTA never causes POST on page GET/open.
3. Render explicit receipt_email form and visible confirmation before submit. TG/no email supported; do not send to auth verification/register/merge. Fake form/return says test simulation, no real charge.
4. Parse intent UUID, fetch own exact status<=20 polls every1500ms then stop with unconfirmed. Stop on account switch/unmount and no-store all responses. Map paid, canceled, unconfirmed, review, partial/full and fiscal status independently. Unknown outcome copy cannot assert charge absence/refund/delivery.
COMPLEXITY: O(1), <=20 local reads per view.

### Algorithm: Resolution, hold and erasure

REQUIREMENT: `FR-payments-readiness-6`
REQUIREMENT: `NFR-payments-readiness-3`
REQUIREMENT: `AC-payments-readiness-6`

REALISES: SC-US-003-2
INPUT: current owner session, bounded closed resolution request, refund-set digest, original accrual, expected end; erase intent.
OUTPUT: append-only resolution/delta, scoped hold/read view or closed refusal.
STEPS:
1. Owner guard returns404 before reading any foreign review. Read inbox/keyset<=100; mutations require current same-origin session. Validate expected digest, UUIDs, evidence_ref1..128 matching [A-Za-z0-9][A-Za-z0-9._:-]* (not a URL/free-text note), safe target minor, action preserve|set_end, expected_end/new_end ISO constraints, idempotency key before locks.
2. Lock affected account NO KEY UPDATE, intent/payment, affected partner FOR UPDATE, subscription (Architecture order). After current owner/erased-status check, return existing same-key resolution receipt if hash matches (without clearing any newer hold), or409 if hash differs. For a new key recheck refund digest/latest resolution/expected end after waits before any access/balance mutation.
3. Compute original accrual from existing immutable accrual, or prospective accrual solely from persisted verified net and existing fixed partner/rate if preserve will fulfill an unfulfilled partial payment whose amount/provenance match the frozen intent. Unrelated amount/identity/missing-snapshot blockers return409; refund resolution cannot waive them. Unknown fee/no eligible accrual implies target=0. Sum all existing old/new clawbacks; require 0<=already<=target<=original. Set_end additionally requires an already granted single funded payment/current linked subscription, matching expected_end and start<new_end<=old_end. Multi-funded correction returns409; preserve works without changing existing end.
4. Insert audited resolution. Append only delta=-(target-already) linked uniquely to resolution when nonzero; replace no accrual, rate or payout. If unfulfilled and partial, preserve first applies frozen entitlement/accrual once using fixed first-paid decision, then verifies the resulting original accrual equals the validated candidate before appending delta, all in this same transaction. Full unfulfilled never grants. Mark resolved for exact digest, retain separate fee/mismatch blockers.
5. Payout availability subtracts only unresolved remaining affected accrual at that cutoff, includes all negative clawbacks/payouts; use the exact hold formula in Architecture, never exclude the whole positive row and then count its negative twice. Existing payout writer under partner lock rechecks this same predicate. CSV excludes withheld amount and labels hold. Cabinet preserves historical aggregate fields and lossless microsecond cursor, adds held_for_review_minor and payable_minor; negative payable displays debt without promising payout.
6. Erase uses established budget/account lock order, increments payment_dispatch_epoch and cancels all queued/not-yet-admitted attempts/retries in the same TX that marks erasing and scrubs snapshot recipient/provider_request_bytes/request_fingerprint. Only frozen outbound body bytes exist before erase; no raw callback body storage. Already committed sender admissions retain only their original single-use <=5s budget; provider requests already authorized/sent cannot be recalled. No new generation may be admitted after erase. No already-admitted process may reload scrubbed contact or extend/reconstruct its token; after deadline it cannot invoke transport. Keep non-PII amount/profile/provider tombstones and financial event digests. Late bind/callback cannot reinsert durable contact, grant access or reattach an erased account. Existing72h photo purge proof is not replaced.
COMPLEXITY: O(refunds+commission entries for one payment); bounded page O(log rows+limit).

## API Contracts

Existing cookie authentication is retained; no Bearer/auth model rewrite. Success envelope `{data:...}`, errors `{error:{code,message}}`; all private reads/mutations no-store.

| Method/path | Closed request | Result / errors |
|---|---|---|
| POST /api/v1/subscription/checkout | key string1..128, receipt_email string<=254; JSON<=4KiB | 201 PendingCheckout or200 CompletedCheckout, exact shapes below;401 account_required;409 account_erasing/already_subscribed/intent_pending/idempotency_conflict/payment_identity_conflict/payment_reconciliation_required/dispatch_in_progress;422 invalid_body;503 fiscal_configuration_unavailable/payment_provider_unavailable. No POST on refused admission |
| GET /api/v1/subscription/intents/:id | own UUID; no user ID query | 200 intent_id/payment_state/fulfillment_state/refund_state/refunded_minor/receipt_registration/current_period_end/mode;404 foreign/missing;503 unavailable. Recipient/secret absent |
| GET /api/v1/admin/refund-reviews | owner only; limit1..100 and bounded exact keyset cursor | 200 bounded non-PII rows, gross/refunded/original_accrual/current_clawback/digest/expected_end/next_cursor;404 nonowner;422 invalid_query |
| POST /api/v1/admin/refund-reviews/:paymentId/resolve | idempotency_key, expected_refund_version(64hex), entitlement_action, expected_end(nullable), new_end(nullable), target_clawback_minor, evidence_ref | 201 resolution_id, cumulative target;200 same replay;404 nonowner/unknown;409 stale_review/unsafe_entitlement_change/idempotency_conflict;422 invalid_resolution;503 dependency_unavailable |
| POST /api/v1/webhooks/payments/:provider | existing raw JSON and trusted origin | 200 applied/duplicate/held/ignored;400 verification_failed;503 retryable. Refused verification never claims key |

### CheckoutResult discriminated response

Both success variants are exactly `{data:{intent_id, payment_state, redirect_url, fulfillment_state, refund_state, receipt_registration, current_period_end, mode}}`; mode=fake|test|live, period end ISO string|null and existing closed state enums apply. No email/raw provider body is returned.

- HTTP201 PendingCheckout: payment_state=pending, redirect_url=validated HTTPS confirmation URL (non-null). Same known pending payment may return201 again without creating a payment.
- HTTP200 CompletedCheckout: payment_state=paid|canceled|needs_review|unconfirmed, redirect_url=null. `needs_review` includes held refund/amount/provenance cases; it does not pretend paid entitlement. Held/blocked payment application uses needs_review; paid does not by itself claim mailbox receipt delivery. Receipt registration remains independent. canceled needs verified provider cancellation. unconfirmed covers a known non-final state with no usable confirmation URL; it never promises charge absence.

A provider timeout may return503 payment_provider_unavailable; it is an error/unknown, not CompletedCheckout.paid or proof of failure. UI retains the same key and retries/status-polls the owned intent; no automatic different-key restart. Request-body schema does not accept return_url/price/profile from client. Auth/error responses are no-store.

### Bounded provider body reader contract

One AbortController/deadline is created before fetch (before admission for POST); no new timer on headers/chunks. Content-Type must be application/json; redirect:error, fixed API origin and strict ID-derived path. Content-Length if present can reject invalid/>65536 early, but never authorizes reading past actual raw-byte cap. Read `response.body.getReader()` chunks, increment actual Uint8Array.byteLength before append; on >65536 cancel reader and abort immediately, buffer/decode nothing beyond cap. Check remaining deadline before/after each awaited read and cancel on expiry, including stalled or absent-length/chunked bodies. Only after a complete <=65536-byte read use fatal UTF-8 decode then JSON parse. Content-Length=small/absent, multibyte text and response.text() string length cannot bypass the cap. Incoming webhook bodyLimit is likewise65536 raw bytes before JSON parse. No raw response/body is logged. Timeout/overflow/cancel is unavailable/unknown; it never asserts the provider did not charge.

## State Transitions

```mermaid
stateDiagram-v2
  [*] --> Created: snapshot committed
  Created --> Pending: provider ID bound
  Created --> Review: ambiguous create deadline
  Pending --> Paid: verified success once
  Pending --> Canceled: verified cancellation
  Pending --> Review: refund before success
  Paid --> Review: partial or full refund
  Review --> Resolved: owner digest-matching decision
  Resolved --> Review: new distinct refund
```

Receipt state is independent; unknown/pending do not prove delivery. Dispatch is separately queued→admitted→finished or queued→canceled. Only admitted commit is causal send authorization; erase wins before that commit => no token/no POST. Erase after it cannot recall the one bounded attempt. Epoch/generation/deadline prevent not-yet-admitted, reused or expired tokens from dispatching. Financial tombstone never transitions to an account-owned entitlement after erasure.

## Error Handling Strategy

Validation422/no writes; foreign404; configuration503/no external POST; stale409/no mutation; provider timeout503/unknown retry within deadline; DB exception rollback503; canceled is authoritative only from provider. Do not log request/receipt/credentials.

## Scenario Coverage

Scenarios in 01_specification.md:6 · claimed by an algorithm:6.

Not claimed by any algorithm: none.

Claimed by an algorithm but absent from 01_specification.md: none.
