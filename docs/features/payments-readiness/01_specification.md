# Payments readiness — specification

PLAN, 2026-12-09; baseline `ede56e05eddf29b82c282a421b91cd9b8caf6054`. This is a prospective code contract, not evidence that real payments, fiscalization or receipt delivery work. Independent VALIDATE precedes implementation. Document roles are exactly `/home/.claude/commands/feature.md`: specification=01_specification.md, pseudocode=02_pseudocode.md, architecture=03_architecture.md, refinement=04_refinement.md, completion=05_completion.md.

## Problem, evidence and boundary

Actual source audit and current Clipmkr comparison are in Architecture. Tarelka creates payments without receipts, retries using mutable price, loses provider ID/provenance, runs background redirect creation as renewal, and treats every partial refund as full revocation/clawback. The existing public offer §5.2 already promises manual renewal without automatic charges. We implement that promise. Price, period, default 50% net commission, individual rates and calendar/hold terms stay under existing contracts; no new tariff, historical financial backfill, provider refund initiation, payouts, card saving or recurring charges.

The local configuration presence check at 21:05 UTC was fake with all three YooKassa credential/mode fields absent. This contradicts old CLAUDE historical claims about a test shop. Code may be implemented and checked with synthetic fixtures while real activation remains blocked on merchant/fiscal configuration. Secrets are supplied privately, never borrowed from Clipmkr. No production changes in this plan.

## Users and measurable outcomes

US-001: As a paying account owner, I want one durable checkout with the receipt contact I confirm, so that a retry does not change my purchase or charge twice.

US-002: As a returning payer, I want to pay again myself after my paid period ends and see the status of this exact purchase, so that I understand what happened without false charge/receipt promises.

US-003: As a refunded payer and referred partner, I want exact partial/full records and an explicit review decision, so that an individual refund does not silently remove unrelated paid rights or the whole commission.

MVP: receipt snapshot, immutable provenance, safe checkout recovery, exact purchase status, GET-only reconciliation, manual renewal, bounded refund review and contested-commission hold. Future: reminder email, automatic recurring, separate receipt creation/closing prepayment receipt, arbitrary multi-period entitlement corrections. Growth/acquisition is not in scope. Sources of future measurements: DB intent/refund/resolution rows, synthetic HTTP transport capture, real PG race assertions, browser network capture. No conversion/revenue target is invented.

### FR-payments-readiness-1

For external YooKassa mode, validate the explicitly selected Yoo receipt fiscal profile before enabling checkout: solution=yoo_receipt, VAT=1 (без НДС), subject=service, payment_mode=full_payment and the Tarelka item description. Explicit runtime inputs YOOKASSA_RECEIPT_VAT_CODE=1, YOOKASSA_RECEIPT_PAYMENT_SUBJECT=service, YOOKASSA_RECEIPT_PAYMENT_MODE=full_payment are required in external mode, without fallback defaults. Owner selected “Чеки от ЮKassa” and “такие же как для clipmkr” on9Dec2026; donor confirmation is pinned in Architecture. tax_system_code is omitted as in that documented donor serializer, without asserting a tax regime. Missing/empty/invalid/unmapped values fail closed with the unavailable consequence. No tax/legal defaults. The initial supported scenario is one-stage simultaneous receipt with `full_payment`; a merchant requiring prepayment/closing receipts or another scenario stays disabled pending a separate validated extension. The only supported solution selector is `yoo_receipt`; third-party cashier and prepayment serializers are outside scope. Readiness is distinct from provider account capability, which remains externally unverified.

### FR-payments-readiness-2

Checkout authenticates an active account and requires a closed body `{idempotency_key, receipt_email}`. The user explicitly confirms a bounded valid billing email; it is not claimed verified and never becomes login/recovery identity. This supports Telegram accounts with no account email. Persist recipient, price/period/description/fiscal profile, validated return_url, exact versioned provider-request UTF-8 bytes, sensitive request fingerprint and provider/environment/merchant identity before the first network call. Derive return_url once from validated APP_ORIGIN plus the intent UUID, never Host; later APP_ORIGIN/price/profile/serializer changes do not rebuild this request. The same key and same body reuse this snapshot; changed contact/body returns 409. Intent creation alone never authorizes a provider POST: the actual sender must make a fresh account-first locked dispatch admission, rereading active status, non-scrubbed frozen bytes and current generation before committing a single-use bounded authorization. Every monetary retry needs a new admission; stale cached queued claims cannot dispatch. Save provider ID conditionally; retry a known ID by GET only. Unknown legacy provenance and an ambiguous unbound create at age >=23 hours require review and cannot trigger another POST. The account lock and one-new-open-intent constraint prevent two distinct keys from opening concurrent checkouts.

### FR-payments-readiness-3

Verify origin, strict body, API-fetched payment/refund, shop, test flag, amount/currency/order and persisted provenance before claiming an event. Apply each payment entitlement once after validated amount/identity; unknown fees hold commission without fabricating net and do not falsify payment success. A success with wrong amount grants no access. Preserve migration019 account first-paid immutable decision and lock order. Expose only the authenticated owner's exact intent status. Reconciliation fetches known IDs only, outside DB locks, and shares the verified application path with webhook. Browser return and account subscription status cannot prove this intent succeeded. Fiscal registration is separate `unknown|pending|succeeded|canceled`, from provider evidence; receipt registration is not mailbox delivery.

### FR-payments-readiness-4

Persist every verified refund ID, payment ID, amount and provider timestamp exactly once. Cumulative total <=gross; partial keeps payment `succeeded` plus refund_state=partial, full alone sets `refunded`. Either requires explicit review; no automatic entitlement revocation or commission clawback. Refund before success establishes a held payment against the immutable intent, fixes first-paid decision from the verified original success, and prevents later success replay from granting/accruing until review. Duplicate/out-of-order notifications must not lose the refund or resurrect an already resolved/full-refunded purchase.

### FR-payments-readiness-5

Background work never creates payments or saves a method. Expired active/canceled/past_due rows cannot block a new manually initiated checkout; a still-paid period returns `already_subscribed`. Existing paid rights last to their recorded end. `/pro` and legal offer keep manual-payment language. Return status is tied to owned intent, has bounded polling and explicit unconfirmed/review/canceled/paid/partial/full states. Any timeout/error says outcome unknown; never “money was not charged” or “will be automatically returned” without evidence. Fake is visibly synthetic and must not be presented as a real purchase.

### FR-payments-readiness-6

Provide owner-only read-only bounded refund review inbox and versioned resolution. Resolution names the exact refund-set digest, original accrual and expected subscription end, an evidence reference, explicit access `preserve|set_end`, and a target cumulative clawback. Append an audit resolution, never edit accrual/history. Delta clawback is target minus already recorded clawbacks; 0<=old<=target<=original accrual. No automatic proportional/fee formula. `set_end` is allowed only for a currently linked single-funded subscription whose expected end matches and whose new end is strictly after recorded period start and at or before current end; multi-funded rights require preserve or separate owner-reviewed correction. For a held partial payment with no prior grant, preserve grants the frozen period exactly once; a fully refunded unfulfilled purchase grants nothing. The unresolved affected accrual remainder is excluded from payout availability/CSV while all historical totals and negative entries remain visible. Review and payout writers share the partner lock, so no contested accrual is paid concurrently. New refunds reopen review with a new digest.

### NFR-payments-readiness-1

All money uses safe integer minor RUB; receipt item sum equals snapshot price exactly. UUIDs/enums/lengths and request schemas are closed. Native fixed-origin HTTPS transport: one <=5s monotonic deadline covers fetch plus entire response-body consumption (POST dispatch admission also consumes this budget); stream and count raw Uint8Array.byteLength before buffering/decode, cancel/abort at >65536 bytes, and never rely on Content-Length or response.text()/JS string length for this bound. Webhook raw bytes are capped at65536 before parse. Reject redirects, non-JSON and invalid UTF-8; no arbitrary API base in production. No SDK/dependency needed. Logs omit secret, Authorization, billing email, raw payload and receipt contents.

### NFR-payments-readiness-2

No provider network inside transaction. PostgreSQL uniqueness and account/intent/payment/partner lock discipline establish idempotency, not in-process flags. Reconcile batches <=20, <=4 in flight, interval >=15min; retries of API GET do not spend money. An unbound create older than23h remains unknown/review. Owned status/inbox pages bounded 50(default)/100(max), no OFFSET over mutable history; no PII in cursors. No public receipt email/history endpoints; private responses no-store, same-origin mutations and current owner auth, foreign resource=404.

### NFR-payments-readiness-3

Erase request serializes with dispatch admission/apply/review under the account lock. Its commit increments dispatch epoch, cancels all not-yet-admitted claims/retries and scrubs durable receipt contact, frozen request bytes and recipient-derived fingerprints; after it, no new dispatch authorization or grant is allowed. Admission commit under active account/non-scrubbed snapshot checks is the causal authorization boundary. One already-admitted attempt may physically start or finish after erase commits: it can invoke transport only once while its original <=5s monotonic admission/fetch/body budget remains, and cannot be reconstructed or extended by a stale process/restart. This residual includes already transmitted provider data, which cannot be recalled or promised erased; no cross-process physical no-POST-after-erase guarantee is asserted. An expired/consumed admission token or superseded/unadmitted queued generation must fail before transport; erase does not retroactively revoke the causal fact of an already committed admission. Late responses/callbacks retain only non-PII financial tombstones and cannot restore durable contact or access. Historical financial rows are not relabeled or backfilled with guessed shop/test facts. Additive migration022 only; migration021 belongs to PWA. Existing account deletion72h/photo pipeline remains intact; financial contact is scrubbed locally; retention of non-PII financial evidence follows a documented release policy, without inventing a statutory duration.

### AC-payments-readiness-1

SC-US-001-1: Given fake, incomplete or malformed fiscal profiles and each absent/empty/invalid input, when config is loaded, then fake stays labeled and external checkout refuses before provider POST; a complete synthetic valid control serializes exactly the chosen receipt profile. Actual adapter tests reject raw bytes>65536 despite absent/falsely short Content-Length or multibyte chunks, cancel redirect/non-JSON/invalid UTF-8, and terminate headers-plus-stalled-body at the original<=5s deadline.

### AC-payments-readiness-2

SC-US-001-2: Given an active Telegram account with email=NULL and a valid confirmed billing contact, when two same-key requests and two different-key requests race, then one immutable intent/provider payment exists; changed recipient conflicts, no auth identity changes, and contact/price/profile changes after creation cannot change retries. Known ID uses GET after24h; unbound ambiguous intent at23h never POSTs again. Frozen return_url and complete provider bytes remain identical after APP_ORIGIN/price/profile changes. With real PG barriers and actual adapter counters: pause after intent commit or before an ambiguous retry admission, let erase commit, then resume =>0 new POST; stale unadmitted/expired generations also produce0 POST. Admission-first behavior follows NFR3, never a physical recall promise.

### AC-payments-readiness-3

SC-US-001-3: Given success, forged origin/shop/test/metadata/amount, duplicate, unavailable provider, erased owner and fee_missing variants, when webhook/reconcile race, then only valid funded intent receives one grant and fixed first-paid decision; failures cannot poison dedup, fabricate net, shorten another period or revive an erased account. Fiscal status is independent of payment and mailbox status.

### AC-payments-readiness-4

SC-US-003-1: Given refunds of 100 then200 minor on a1000 minor payment, duplicates/reordering/over-refund and refund-before-success, when notifications race, then total=300 and partial, no automatic revoke/full clawback; final700 yields full exactly once, stays review until a version-matching explicit resolution, and later success does not regrant.

### AC-payments-readiness-5

SC-US-002-1: Given active-future, canceled-future, expired-active, past_due-expired, fake and unknown purchase states, when user views `/pro`, returns with an intent or the maintenance timer runs, then only an explicit eligible checkout click POSTs payment, exact intent is polled <=20 times/1.5s, expired rows allow manual repayment, and all unknown/canceled/review/receipt states use evidence-based copy. Checkout returns201 only for pending with a safe non-null redirect_url; paid/canceled/needs_review/unconfirmed return200 with redirect_url=null and their exact discriminated payment_state, never a redirect requirement on a completed purchase. Page opens/GET/renewal ticks create zero payment requests.

### AC-payments-readiness-6

SC-US-003-2: Given partial/full review, original accrual500 and prior clawback100, when authorized owner resolves target200, then append delta=-100 once; target<100 or>500, stale digest/end, foreign owner, malformed body and unsafe multi-funded set_end fail with zero financial/access changes. Simultaneous refund/resolution/payout cannot pay contested remainder. Erasure during create/refund/resolution leaves durable contact/request/fingerprint scrubbed and no restored access. Test both account-lock orders: erase-before-admission gives0 POST; admission-first allows at most the single already-authorized attempt within its original budget, including a pause between admission and invoke; after expiry or on stale retry there is0 fresh dispatch. No result or stale process may rehydrate durable PII. Historical sums and lossless pagination remain complete.

## Criterion scenarios

| Criterion | Named scenario | Algorithm | Test layer |
|---|---|---|---|
| AC-payments-readiness-1 | SC-US-001-1 | Fiscal profile and snapshot | unit/transport |
| AC-payments-readiness-2 | SC-US-001-2 | Durable checkout | real PG concurrency + HTTP |
| AC-payments-readiness-3 | SC-US-001-3 | Verified application and reconciliation | real PG + transport |
| AC-payments-readiness-4 | SC-US-003-1 | Exact refund ingestion | real PG concurrency |
| AC-payments-readiness-5 | SC-US-002-1 | Manual renewal and purchase view | browser + HTTP |
| AC-payments-readiness-6 | SC-US-003-2 | Resolution, hold and erasure | real PG concurrency + browser |
