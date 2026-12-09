# Prepare honest YooKassa payments, receipts and refunds

## Why

Tarelka creates redirect payments without fiscal receipt data or durable provider binding, its background renewal repeats redirect creation, and partial refunds revoke the entire subscription/commission. Current source and pinned Clipmkr audit are in `docs/features/payments-readiness/03_architecture.md`. Historical documentation is not current activation evidence.

## What Changes

- Immutable checkout snapshot, explicit billing receipt contact, Yoo receipt profile, merchant/test provenance and bounded ambiguous retry recovery.
- Exact owned intent status, separate fiscal registration and GET-only reconciliation; manual renewal without background charges/payment creation.
- Exact cumulative partial/full refunds, held review, bounded owner versioned access/clawback resolution and affected commission payout hold.
- Account-locked causal dispatch/erase admission with stale retry cancellation and precise one-attempt in-flight residual, frozen return_url/exact request bytes and capped byte-stream/deadline transport.
- Contact erasure and conservative unknown legacy handling; preserve immutable first-paid partner and complete financial history.

## Impact

Five SPARC documents define FR/NFR/AC and six algorithms. Reserved migration022, existing API/web/db only. User selected Yoo receipts and reuse of actual documented Clipmkr VAT1/service/full_payment9Dec2026; no merchant/key copying or invented tax-system number. Code remains testable in fake mode while real activation requires Tarelka-specific credentials and fiscal enablement evidence. No tariff/rate/license changes, historical financial backfill, real charges/refunds/payouts or deployment in PLAN. Independent validation remains required.
