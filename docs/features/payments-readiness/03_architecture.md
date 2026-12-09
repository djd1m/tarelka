# Payments readiness — architecture and source audit

## Architecture Overview

Existing modular monolith inside API plus Next frontend and PostgreSQL. No new service, queue, SDK or external sender. PWA/browser and Telegram use the same authenticated checkout.

```mermaid
flowchart LR
  Browser[Browser / PWA / Telegram] --> Web[Next /pro and owner review]
  Web --> API[Fastify checkout / status / webhook]
  Yoo[YooKassa API] --> API
  API --> PG[(PostgreSQL intents / refunds / ledger)]
  API --> Yoo
  Maint[GET-only reconcile timer] --> API
```

## Observed actual sources

Tarelka baseline `ede56e05eddf29b82c282a421b91cd9b8caf6054`; no reliance on historical CLAUDE operational claims.

| Actual file | Observed gap or existing safeguard | Planned treatment |
|---|---|---|
| apps/api/src/payments/yookassa.ts | POST amount/capture/redirect/description/metadata only; checks fetched recipient/account and test flag already; ignores receipt_registration; refund amount normalized correctly | Preserve existing verification, add receipt and immutable identity/status output |
| apps/api/src/routes/subscription.ts | intent stores only price; retry POST uses current deps.priceMinor, ID not saved; status query active ignores expiry; no active-account recheck | Snapshot all purchase fields, account lock/open-intent uniqueness, ID binding and GET recovery, active account/paid-until checks |
| apps/api/src/routes/payments-webhook.ts | verifies before claim/outside TX; payment dedup/account NO KEY UPDATE and first-paid decision already present; mismatched amount still grants subscription; applyRefund discards refund and always expires subscription | Shared verified application; block wrong amount grant; exact refund ingestion + manual review |
| apps/api/src/renewals/renew.ts, loop.ts, bootstrap.ts | every lease fence creates a new intent/redirect POST; saved method and user contract absent; returned URL unused; releaseLease lacks fence despite comment | Remove background create capability entirely, replace registration with GET-only reconciliation; do not repair fictional recurring mechanism |
| apps/api/src/commission/accrue.ts; migrations010/019 | net/rate/hold, immutable account first-paid; one full clawback per payment | Preserve accrual/rate/first-paid, introduce append-only resolution deltas with new scoped uniqueness |
| apps/api/src/routes/admin.ts, payout-details.ts, earnings.ts | payout locks partner but sums all matured commissions; full totals and lossless pagination recently fixed | Same shared review hold calculation in owner payout, CSV and cabin payable field, preserve full historical totals/cursors |
| apps/web/app/pro/screen.tsx, return/screen.tsx | manual copy already on /pro; errors falsely promise no charge; return ignores intent and treats past_due as failed/automatic refund | Explicit receipt contact confirmation; exact owned purchase status and unknown copy |
| apps/web/app/legal/documents/public-offer.json §5.2 | manual payment, no automatic card debit explicitly stated | Preserve that policy; no new recurring terms |
| apps/api/src/routes/account-delete.ts; apps/recognizer/src/consent/erasure-job.ts | account/request and terminal deletion locks, token cleanup and photo purge; no receipt data yet | Add immediate contact scrub in erase transaction; preserve photo purge72h and existing deletion order |

## Read-only Clipmkr reuse inventory

Local clean checkout pinned `d35c15bdbf3f01e4188d4a7494f06bc021b38906` (HEAD verified 2026-12-09; not mutated).

- `apps/web/src/server/payments/yookassa.ts`: snapshot receipt wire/customer/items; fetched payment identity contains provider/environment/merchant; strict remote validation.
- `packages/db/src/payments.ts`, `apps/web/src/server/billing-handler.ts`: create intent atomically captures receipt and identity, saves provider ID, known ID GET reuse and23h stop before provider24h idempotency expiry. Its account-email-verified gate is product-specific: not portable to Telegram Tarelka accounts with no email. We use explicit, unverified billing contact, no account merge or auth change.
- `packages/db/src/payments.ts::recordVerifiedRefund`: intentionally manual operator review, refund-before-payment row. We reuse manual-review decision, not its blanket refunded label or omission of exact refund amount.
- `packages/db/src/billing-notice-ledger.ts`, `apps/web/src/server/billing-notices.ts`: manual billing reminders, delivery claims/lease and frozen mail payload. No automatic charge. Reminder email infrastructure and Clipmkr credit/SKU rules are outside this feature.
- `features/yookassa-live-activation/11_autopay-deferred.md`: owner deferred recurring11Nov; current source has no backend automatic payments. This decision describes Clipmkr only; Tarelka's own offer independently supports manual payment.
- `openspec/changes/yookassa-receipts/fiscal-values-20261111.md` and `features/yookassa-receipts/11_fiscal_confirmation.md`: actual owner-confirmed VAT1/service/full_payment, runtime profile acceptance recorded historically. Owner now explicitly selected “Чеки от ЮKassa” and “такие же как для clipmkr” for Tarelka. These fiscal selections are authorized for reuse; merchant/keys/account capability are not. No tax-system number is inferred from VAT1. Yoo receipt serializer omits `tax_system_code`, matching actual donor serializer and Yoo receipt documentation. Current private Clipmkr profile is absent on this host; no current runtime claim is made. The9Dec2026 owner selection authorizes these documented actual values for Tarelka, without backdating proof. No secret/profile dump is needed.

## Component Breakdown and closed contracts

The initial implementation supports only YooKassa receipts, one-stage simultaneous full payment. Supported profile is versioned and explicit; VAT selection remains required runtime input (owner selected1), subject service, mode full_payment. No external-cashier branch or prepayment settlement is claimed. Receipt `customer.email` is billing-only; no verification claim, recovery or identity link. Internet is explicitly true for this online service; timezone is omitted because it applies to marked goods, tax_system_code is omitted because Yoo receipts ignore it (primary OpenAPI below). No tax-system number is inferred. Unsupported scenarios block activation, not synthetic code checks.

`CreatePaymentInput` consumes only the final sender admission token and its re-read exact frozen provider bytes/identity; live adapter refuses an absent receipt or an unadmitted/expired/reused token. The dispatch helper is the sole create caller; queued intent metadata alone cannot call it. Snapshot freezes complete body bytes and return_url at creation; current APP_ORIGIN/price/profile/serializer changes cannot alter a repeated POST. `RemotePayment` exposes identity and fiscal registration. `RemoteRefund` adds own fiscal registration and preserves exact amount. Provider normalization remains code-owned and fixed-origin. Fake implements equivalent deterministic contract with explicit fake identity and partial-refund fixture support.

Closed `PaymentState`: created|pending|paid|canceled|unconfirmed|needs_review. Closed fulfillment: unfulfilled|granted|blocked. Closed refund: none|partial|full. Closed receipt registration: unknown|pending|succeeded|canceled. Receipt canceled/pending requires operational follow-up; payment success/access does not change just to manufacture a receipt-success claim. Unknown registration never means no fiscal duty. Delivery-to-mailbox is not available from these fields and is not exposed as delivered.

`GET /subscription/intents/:id` owns exact purchase status, not generic subscription. No email, provider raw object or sensitive confirmation query in telemetry. Browser may display provider confirmation URL only after active owner/frozen identity checks. Reconcile state is durable; one process timer is just a trigger. After erased account a verified linked monetary event may update non-PII tombstone/review but cannot reacquire contact/access.

## Technology Stack

| Layer | Technology | Rationale |
|---|---|---|
| Frontend | existing Next/React /pro + owner UI | one flow for PWA and Telegram |
| Backend | Fastify Node22 TypeScript native fetch | existing adapter, no SDK install |
| Database | PostgreSQL16 existing pg | exact unique constraints/locks/append-only decisions |
| Cache | none for payment/private status | no-store; SW must exclude /api and /pro private responses |
| Queue | DB state + bounded GET-only timer | restart safe, no background monetary POST |
| Infrastructure | existing compose/Caddy | API alone receives payment secrets, no new ports |

## External Dependencies

Primary documentation opened through web2026-12-09. Quotes establish provider capability, not actual Tarelka merchant enablement. No provider SDK/version claim is needed: project uses direct HTTP.

| Capability needed | Provider / API | Evidence | Verdict | Requirements relying on it |
|---|---|---|---|---|
| Receipt with payment, customer email and items | YooKassa receipt payment request | [Receipts at payments](https://yookassa.ru/developers/payment-acceptance/receipts/54fz/yoomoney/payments), checked2026-12-09: “объект `customer` с электронной почтой пользователя” (spacing normalized); docs name receipt/items and registration separately | CONFIRMED | FR-payments-readiness-1/2 |
| Fiscal delivery by provider and status observation | Yoo receipts | [Yoo receipts](https://yookassa.ru/developers/payment-acceptance/receipts/54fz/yoomoney/basics), checked2026-12-09: “ЮKassa могла доставить чек”; [payment status](https://yookassa.ru/developers/payment-acceptance/receipts/54fz/yoomoney/payments): `receipt_registration` | CONFIRMED | FR-payments-readiness-3 |
| VAT/full-payment/service enum meanings | Yoo fiscal values | [Parameter values](https://yookassa.ru/developers/payment-acceptance/receipts/54fz/yoomoney/parameters-values), checked2026-12-09: “Без НДС”; VAT1 differs from0% VAT2; full_payment/service documented; code11/12 also exist so old1..6 bounds are insufficient | CONFIRMED | FR-payments-readiness-1 |
| Remote status and source verification | Yoo notifications + GET payment/refund | [Notifications](https://yookassa.ru/developers/using-api/webhooks), checked2026-12-09: “Проверьте текущий статус объекта”; IP list shown in same page | CONFIRMED | FR-payments-readiness-3/4 |
| Idempotent POST limited to24h | Yoo request protocol | [Interaction format](https://yookassa.ru/developers/using-api/interaction-format), checked2026-12-09: “ЮKassa обеспечивает идемпотентность в течение24 часов” (spacing normalized) | CONFIRMED | FR-payments-readiness-2 |
| Exact partial/full refund and fiscal refund registration | Yoo refunds | [Refunds](https://yookassa.ru/developers/payment-acceptance/after-the-payment/refunds), checked2026-12-09: “Возврат платежа может быть”; [refund receipts](https://yookassa.ru/developers/payment-acceptance/receipts/54fz/yoomoney/refunds): “Статус регистрации чека” / `receipt_registration`. Partial refunds require receipt data at initiation by operator | CONFIRMED | FR-payments-readiness-4/6 |
| Yoo profile omits tax-system/timezone for service, internet=true | Yoo official OpenAPI ReceiptData/TaxSystemCode | [API OpenAPI YAML](https://yookassa.ru/developers/api/yookassa-openapi-specification.yaml), fetched2026-12-09; “Для Чеков от ЮKassa: параметр передавать не нужно”; timezone “только если в чеке есть товары”; internet defaults true. SHA256 cf712568e17c3b06d2c858d2601cf4f74e8600a52b7c708a2b3bfcdf52fc650e | CONFIRMED | FR-payments-readiness-1 |
| True recurring requires saved method/consent/merchant enablement, deliberately excluded | Yoo recurring docs | [Recurring basics](https://yookassa.ru/developers/payment-acceptance/scenario-extensions/recurring-payments/basics), checked2026-12-09: “вы получаете согласие пользователя”; [saved-method charge](https://yookassa.ru/developers/payment-acceptance/scenario-extensions/recurring-payments/pay-with-saved): `payment_method_id` | CONFIRMED | FR-payments-readiness-5 (no recurring) |

Actual Tarelka shop, enabled fiscalization/provider, live credentials, notification endpoint and real receipt registration are **unverified deployment state**, not an uncited API capability. Activation unit is blocked until checked privately; no live call is made in PLAN.

## Data Architecture

Migration022 is reserved; migration021 is PWA. Add epoch/attempt admission state plus snapshot/refund/resolution columns/tables and indexes; preserve historical values/amounts/ledger. Old provenance=null/unknown, never rewrite fake/test/live from current config. New uniqueness uses full identity for intent provider ID/payment/event/refund and retains a separate legacy uniqueness predicate for unknown rows; migration must prove no old row changes and reject collisions instead of silently adopting one. New-created-known intent partial unique(account_id) prevents different-key races; legacy ambiguous created intents need explicit review, never replay POST.

For financial fields new fee/net nullable means unknown; old stored values are not repaired. Distinguish fee_missing from refund review and amount/identity issues; resolving a refund cannot clear unrelated blockers. New fulfillment marker must not reset historical paid entitlement. Legacy rows without safe grant evidence remain legacy_unresolved/read-only review; no retroactive regrant, first-paid rewrite, commission or price backfill.

Resolution deltas reference refund_resolution, replacing only the overbroad new-clawback uniqueness: unique(payment_id) WHERE clawback AND resolution_id IS NULL for old rows; unique(resolution_id) for new rows. Sum both old/new clawbacks in cumulative bound. Refund_version=SHA256 of canonical sorted `(full identity,refund_id,amount_minor)` set; schema version included. Full refunds continue full even if an old success arrives. Another distinct refund changes digest and reopens hold; replay of the same refund does not.

## Security Architecture and lock contract

The single order for monetary writers is account NO KEY UPDATE → intent → payment → sorted affected partner rows FOR UPDATE → subscription → commission/resolution/event rows. Read-only lookups may identify account/partner before locks but must recheck after locks. Missing payment rows need an account/intent serialization point before uniqueness insert; unknown-unowned financial tombstone paths use a transaction advisory lock derived from full payment identity before row lookup and never later acquire account in that path. No code path holds provider network and DB transaction together. Dispatch admission uses account NO KEY UPDATE then intent/attempt under this same order; intent creation does not grant send authorization. Payout writer locks partner only and never waits on account/payment; it re-reads review hold under lock. All success accrual/refund/resolution writers must take same partner lock before commission/hold changes. Existing account first-paid helper remains authoritative; account NO KEY UPDATE permits FK KEY SHARE for cross-partner notification safety.

Erasure first uses existing scan-budget lock then account lock; it does not acquire monetary rows before account. In erase_all (not withdraw alone) increment dispatch epoch, cancel queued/not-yet-admitted retries and scrub recipient, frozen provider bytes and request fingerprint together with erasing state. A sender must re-read active/non-scrubbed snapshot and epoch/generation in its fresh admission TX; callbacks recheck account and cannot regenerate durable contact from client/remote payload. Scrub recipient-derived request_fingerprint together with contact; a hashed email is not anonymous. Retain immutable non-PII financial proof under policy, no raw body retention (only financial-event digest). GDPR/152-FZ/54-FZ retention period is not chosen here: activation runbook must document owner policy and residual external provider data. Existing older auth PII behavior is separate debt, not silently declared solved.

Hold math: maintain historical balance unchanged. At a given payout cutoff, `payable = matured positive ledger + all negative ledger - eligible contested remainder`; for each unresolved affected payment, contested remainder is original accrual minus cumulative clawback, and is deducted only if that accrual is matured at this cutoff. Example500 accrual/100 prior clawback =>400 balance,400 hold,0 payable, not-100. UI labels held amount; completed payouts are not reversed. Negative payable is debt; never a negative outgoing payment. Concurrent new refund vs payout serializes on partner, so whichever commits first is visible; a payout committed before receipt of a new external refund cannot be retroactively prevented.

## Dispatch admission versus erasure (V-PAY-01 correction)

Causal admission commit is the sole authorization boundary. The actual sender starts an unextendable local monotonic5s budget, locks account NO KEY UPDATE then intent/attempt, re-reads active account plus non-scrubbed exact provider body, current epoch and queued generation/deadline/identity, and atomically claims one admission generation. Its returned single-use token is local to that invocation; queued claims carry no recipient and no persisted admitted row can mint a replacement token after restart. Intent commit and precomputed/cached contact never suffice. Admission SQL lock/statement/client timeouts are capped by the remaining budget and return no token on timeout. Remaining budget covers admission wait, fetch and full response stream; a delayed sender must drop the token when spent. At most one non-expired admission per intent; any retry after an unknown result must separately re-admit under current account/epoch and the original23h create cutoff.

Erase and admission contend on the same actual account row lock. If erase commits first, its epoch increment, cancellation and scrub make admission refuse =>0 POST, including a process paused after original intent commit or before an ambiguous retry. If admission commits first, the one attempt is causally authorized even if a scheduler pause lets erase commit before physical transport invocation. It may invoke once only before its original monotonic deadline; afterward0 invoke. Already sent provider data/processing cannot be recalled, so no physical no-POST-after-erase-commit or external erasure/completion promise is made. Local response handling can retain only non-PII linked evidence and cannot restore contact/access; the token is discarded on terminal/abort/expiry. No process may reconstruct/reload recipient or use a queued/superseded/expired generation to bypass fresh admission. These are authorization guarantees, not a fictional cross-process network mutex. Erasure does not wait on provider network and keeps its existing deadline.

Required proof: real PostgreSQL barriers at intent commit, final account-lock admission and post-admission/pre-invoke; actual adapter transport counters/bytes. Erase-first0POST; admission-first at most its one original-budget attempt/no local PII/access restoration; ambiguous retry erased before admission0newPOST; stale queued/expired/superseded token0POST. Test a paused pre-invoke token beyond deadline. Mutation removing the locked sender re-read/generation check must turn erase-first/stale tests red.

## HTTP boundary (V-PAY-02/03 correction)

The Pseudocode CheckoutResult discriminant is normative for P3/P4:201 pending requires redirect_url;200 paid/canceled/needs_review/unconfirmed requires null. Explicit503 is unknown, not no-charge. Frozen provider_request_bytes include return_url and all body members, with no secret Authorization header stored; same merchant secret rotation may authenticate the same frozen request. Repeated POST bytes and idempotence key are identical across APP_ORIGIN/offer/profile changes; known provider ID only GETs.

Replace inherited response.text()/string-length checks with a capped raw-byte reader: total Uint8Array bytes<=65536 before buffer/decode, fatal UTF-8 then JSON parse, reader cancel+AbortController on overflow/deadline. One<=5s monotonic budget covers headers and every body read; Content-Length is only an early rejection hint. Redirects/non-JSON/falsely short or absent Content-Length, chunked multibyte overflow and stalled bodies have adapter-level transport tests. POST shares its original admission deadline; no body/read retry extends it.

## File ownership and units

| Unit | Exclusive product files | Dependencies / proof |
|---|---|---|
| P1 schema/domain | packages/db/migrations/022_payments_readiness.sql; packages/db/src/payments-readiness/*; matching new DB tests | validated plan; synthetic old migration fixtures, real PG constraints |
| P2 provider/config | apps/api/src/payments/{provider,yookassa,fake,select-provider}.ts; new receipt config/helper; unit/transport fixtures | P1 exported contract; exact frozen request/origin/timeout/status proofs |
| P3 payment writers/review | routes/subscription.ts, payments-webhook.ts, admin.ts, earnings.ts, payout-details.ts; commission/accrue.ts; new refund-review route/helpers; related PG tests | P1/P2; all races and old partner regressions |
| P4 manual UI | apps/web/app/pro/{screen.tsx,return/screen.tsx}; new billing-contact/status/owner-review components and browser fixtures | P3 API; narrow desktop/mobile preview and UI review |
| Integration owner | bootstrap.ts, server.ts, env.ts; renewals removal/replacement; erasure-job.ts + account-delete.ts; db exports; shared types/indexes; compose/env/package/lock; full validation | one writer only; P1..4 then regression/checks, no SDK/package changes expected |
| Independent validation/review | validation-report.md then review-report.md and QE receipt | fresh reviewer; cannot be authored by implementation author as independent |

Every future worker gets isolated worktree, RUN_ID/WORK_UNIT_ID/absolute trace path and explicit file list. API route files owned P3 are not concurrently changed by integration; coordination hands off after P3 commit. All root/shared manifests have one integration writer. No product file is edited in PLAN.

## Scalability Considerations

Bounded indexes/pages and batches; transactions hold only local data. Payment-specific row/advisory serialization and partner payout lock are PostgreSQL authorities across replicas. Timer overlap cannot cause double grant because unique identity/fulfillment and conditional states are durable. Receipt status poll is bounded and does not create receipts again. PWA SW additions must retain private API/pro exclusion; it is a separate feature and must be retested after integration.
