# Payments readiness design

Normative detailed contracts: `docs/features/payments-readiness/01_specification.md` through `05_completion.md`.

## Decisions

1. Existing native HTTP adapter; one-stage Yoo receipts only. Snapshot price/period/description/recipient/fiscal profile and provider/environment/shop before network; known provider ID is recovered by GET.24h provider idempotency is bounded by a23h local unbound-create deadline.
2. Receipt contact is explicitly user-declared, format-validated and visibly confirmed, not a verified auth email. Telegram accounts with no email pay without a second identity, account merge or auth change.
3. Callback is a signal to fetch and verify; origin/shop/test/order/gross and persisted provenance precede event claim. Payment fulfillment occurs once. Generic subscription cannot prove exact purchase status. Receipt registration is distinct from payment and delivery.
4. Refund amount/ID retained exactly; partial never means full. Both partial/full enter manual review, preserving existing paid rights/commission until explicit audited resolution. Refund-before-success holds fulfillment; matching review can grant a partially refunded unfulfilled purchase once. Version digest and cumulative original-accrual bound protect repeated resolution. Single-funded set_end guard protects unrelated paid periods.
5. Payout availability subtracts only matured unresolved affected accrual remainder, includes all negative ledger entries, and serializes review/refund/payout under the affected partner lock. Historical totals/lossless cursors remain intact.
6. No background payment creation. Manual renewal after paid expiry; provider reconciliation only fetches known IDs in bounded batches. Erase scrubs recipient immediately and late results cannot restore identity/access.

## Migration and ownership

Migration022 adds provenance/snapshots/refund/resolution fields and safe indexes without guessing old facts;021 reserved PWA. Shared integration owner alone changes bootstrap/env/compose/db exports/erasure/shared manifests. P1..P4 ownership and all locking/API/state/error contracts are in Architecture/Pseudocode. No SDK installation expected. Runtime implementation/review and activation remain separate gates.
