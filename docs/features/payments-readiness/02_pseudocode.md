# Payments readiness — algorithms

Prospective contract. Source role: `01_specification.md`. Six procedures cover all declared keys; code/test execution is not asserted.

## Data Structures

All entities have id: UUID and created_at: Timestamp; legacy provider IDs remain text.

- PaymentIdentity: provider=fake|yookassa, environment=fake|test|live|unknown, merchant_id nullable only for fake/unknown; exact tuple is immutable.
- payment_intent: existing fields plus identity, provider_payment_id, frozen period_days, receipt_snapshot JSON (recipient, item amount/currency/quantity, description, fiscal profile/version), request_fingerprint (sensitive request digest, scrubbed on erase), first_dispatch_at, failure_reason. Unknown legacy fields remain unknown. Body/price/contact are not rebuilt at retry. One new known-provenance `created` intent per account.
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
OUTPUT: owned intent ID/confirmation URL or closed error.
STEPS:
1. Apply rate limit before parsing; authenticate active account, validate JSON <=4KiB, exact fields/key/contact (ASCII email local-part1..64/domain labels1..63, no leading/trailing/consecutive local dots; domain lowercased, local case preserved). Begin transaction; lock account NO KEY UPDATE; recheck active status.
2. Find same-key intent first. IF matching fingerprint RETURN frozen record; IF changed request RETURN409 idempotency_conflict. ELSE IF valid paid-until>now RETURN409 already_subscribed; IF unknown legacy/unresolved create exists RETURN409 payment_reconciliation_required; IF another open new intent exists RETURN409 intent_pending with own ID.
3. Atomically insert complete snapshot/new open intent under unique account/key and new-open index; commit. No provider work inside transaction.
4. IF frozen identity differs from selected provider RETURN409 payment_identity_conflict. IF linked provider ID exists GET it, verify using Algorithm3, return existing pending URL or status. Do not POST again.
5. IF first-dispatch/created age invalid or >=23h and no provider ID RETURN409 payment_reconciliation_required. Set first_dispatch_at once in short transaction before POST; retry never advances this deadline.
6. POST exact frozen request with idempotence-key=intent UUID. Timeout leaves unknown created state; retry uses same snapshot/key only within deadline. Valid response must match identity/order/amount. Conditional provider ID bind accepts same ID and refuses a different ID. A succeeded/canceled response returns exact state without demanding a redirect URL; pending requires a safe confirmation URL. Recheck account active and snapshot not scrubbed after external return before emitting confirmation URL; erased result is held/tombstoned.
COMPLEXITY: O(log intents), one bounded provider call.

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
6. Erase uses established budget/account lock order and scrubs receipt snapshot recipient/request PII immediately; no raw request storage. Scrub request_fingerprint too because a contact-derived digest is not anonymous. Keep non-PII amount/profile/provider tombstones and financial event digests. Provider results arriving after erase cannot reinsert PII/contact, grant access or attach tombstone to another account. Existing 72h photo purge proof is not replaced.
COMPLEXITY: O(refunds+commission entries for one payment); bounded page O(log rows+limit).

## API Contracts

Existing cookie authentication is retained; no Bearer/auth model rewrite. Success envelope `{data:...}`, errors `{error:{code,message}}`; all private reads/mutations no-store.

| Method/path | Closed request | Result / errors |
|---|---|---|
| POST /api/v1/subscription/checkout | key string1..128, receipt_email string<=254; JSON<=4KiB | 201 intent_id/redirect_url;401 account_required;409 account_erasing/already_subscribed/intent_pending/idempotency_conflict/payment_identity_conflict/payment_reconciliation_required;422 invalid_body;503 fiscal_configuration_unavailable/payment_provider_unavailable |
| GET /api/v1/subscription/intents/:id | own UUID; no user ID query | 200 intent_id/payment_state/fulfillment_state/refund_state/refunded_minor/receipt_registration/current_period_end/mode;404 foreign/missing;503 unavailable. Recipient/secret absent |
| GET /api/v1/admin/refund-reviews | owner only; limit1..100 and bounded exact keyset cursor | 200 bounded non-PII rows, gross/refunded/original_accrual/current_clawback/digest/expected_end/next_cursor;404 nonowner;422 invalid_query |
| POST /api/v1/admin/refund-reviews/:paymentId/resolve | idempotency_key, expected_refund_version(64hex), entitlement_action, expected_end(nullable), new_end(nullable), target_clawback_minor, evidence_ref | 201 resolution_id, cumulative target;200 same replay;404 nonowner/unknown;409 stale_review/unsafe_entitlement_change/idempotency_conflict;422 invalid_resolution;503 dependency_unavailable |
| POST /api/v1/webhooks/payments/:provider | existing raw JSON and trusted origin | 200 applied/duplicate/held/ignored;400 verification_failed;503 retryable. Refused verification never claims key |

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

Receipt state is independent; unknown/pending do not prove delivery. Financial tombstone never transitions to an account-owned entitlement after erasure.

## Error Handling Strategy

Validation422/no writes; foreign404; configuration503/no external POST; stale409/no mutation; provider timeout503/unknown retry within deadline; DB exception rollback503; canceled is authoritative only from provider. Do not log request/receipt/credentials.

## Scenario Coverage

Scenarios in 01_specification.md:6 · claimed by an algorithm:6.

Not claimed by any algorithm: none.

Claimed by an algorithm but absent from 01_specification.md: none.
