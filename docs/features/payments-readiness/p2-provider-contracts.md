# P2 provider, fiscal snapshot and bounded transport ports

Normative spec SHA256: `6987d7a5bd29af9259b463a28c2126b2024b3d5f2a9f6f381491d62fc2b0aa3d`.
This document defines the actual P2 ports. It is not whole-feature review or live
activation evidence. Merchant credentials remain unavailable; no provider call,
fiscal receipt, charge, refund or deployment was performed during this unit.

## Provider port and P3 call order

`provider.ts` exports `ReadyPaymentProvider extends PaymentProvider`, implemented
by both actual factories and returned by `selectPaymentProvider`:

- `identity: PaymentIdentity`, `mode: 'fake'|'test'|'live'`, `receiptProfile`;
- `prepareDispatch(pool: DbPool, claim: DispatchClaim): Promise<PaymentDispatchToken>`;
- `createAdmittedPayment(token): Promise<RemotePayment>`;
- `getPayment(providerId)` and `getRefund(providerId)`;
- existing `verifyNotification(context)` retains source-IP-before-parse and
  authenticated remote GET verification before a webhook can be applied.

Canonical DB types are imported from `@n4/db`; no duplicate wire/domain types were
invented. Legacy `PaymentProvider` remains structurally compatible for old test
ports. Its optional remote `identity`/`receiptRegistration` do not make a legacy
mock trusted: P3 must require a concrete readiness adapter and exact immutable
identity, rather than invent provenance for missing values.

P3 must call: NEW purchase serialization -> create/reuse immutable intent ->
known provider ID GET-only OR queue -> prepareDispatch -> createAdmittedPayment ->
validate/bind ID -> verified application. P3 owns `finishPaymentDispatch` with the
original queued claim and terminal best-effort outcome, late-erasure result
handling, HTTP response discriminants and the GET-only reconciliation loop.
No account/intent transaction may surround network calls.

**Real legacy `createPayment(input)` always rejects
`fresh_dispatch_admission_required` before transport.** The old renewal/checkout
paths must switch before release. Fake legacy create remains for existing
synthetic fixtures; it cannot reach a real provider. New fake dispatch uses the
same fresh admission and token checks, while its financial facts and successful
receipt registration are explicitly simulated (`mode=fake`).

## New-intent serialization and configuration

`purchase.ts` exports `serializePaymentPurchase({orderId,amountMinor,periodDays,
description,appOrigin,receiptEmail,profile}): FrozenPurchase`. It validates the
canonical billing-contact rules without altering authentication, freezes the
validated HTTPS origin plus `/pro/return?intent=<orderId>`, and emits complete
UTF-8 request bytes with exact RUB amount, capture, redirect, description, order
metadata, customer email and one service item. It explicitly sends
`receipt.internet=true`, VAT1 (без НДС), service, full_payment and quantity1.00.
It omits tax_system_code/timezone/card-saving/payment_method_id entirely.

`receipt-config.ts` parses the explicit three variables:
`YOOKASSA_RECEIPT_VAT_CODE=1`, `YOOKASSA_RECEIPT_PAYMENT_SUBJECT=service`,
`YOOKASSA_RECEIPT_PAYMENT_MODE=full_payment`. Live selection requires them in
addition to provider/shop/key/test flag. Missing, empty or other values refuse
configuration. Fake's code-owned profile is explicit and is never a live fallback.
Direct `createYooKassaProvider` also requires the closed validated receipt profile.
Its optional `requestBudgetMs` can only tighten the server-owned bound1..5000;
there is no env/client option to extend the deadline or change the API origin.
Root must wire fiscal raw config names through shared env/Compose; this worker
does not edit those shared files. The original explicit N4_PAYMENTS_MODE contract
is retained: the production fake setting stays fake, and missing mode fails.

The provider validates persisted bytes against the closed service/request shape
before use but sends those same bytes; it never rebuilds retries from current
price/origin/profile/config. The P1 stored intent is authoritative. Unsafe saved
card fields, wrong order/receipt/sum/return path refuse before POST.

## Fresh admission capability and response limits

`dispatch.ts` has a private token class, provider-local WeakMap and no exported
constructor/conversion from `CommittedDispatchAdmission`. Preparing invokes the
actual P1 fresh admission transaction with an original monotonic <=5s budget.
Only its successful commit can populate the map. JSON serialization refuses;
empty/cloned/prototype-forged/other-provider tokens confer no authority. Consume
deletes capability before validation/await/transport, clears its expiry timer,
and checks the original remaining budget. Unused capability material is evicted
at the original deadline. A persisted admitted row or process restart cannot mint
a new token; retry must re-enter current database admission checks.

Only `createAdmittedPaymentTransport(...).create(token)` reaches the **private**
POST transport. The exported `requestPaymentJson` read port explicitly forwards
only GET fields and cannot forward raw body bytes as POST authority. API origin is
fixed `https://api.yookassa.ru/v3`; paths contain only closed payment/refund IDs.

One original budget covers invocation, headers and every body read. The adapter
aborts/cancels on deadline or overflow, counts each raw chunk before copying,
accepts at most65536 bytes, then uses fatal UTF-8 and JSON object parsing. Missing
or dishonest Content-Length cannot bypass it. Non-JSON, redirects, invalid body,
overflow and timeout are provider unavailable/unknown, never proof of no charge.
No response/contact/Authorization is logged or stored by the adapter.

Erasure-before-admission prevents POST. An already committed admission can make
its one bounded causal request even if erase wins before invocation; this is the
normative residual, not an impossible physical no-POST-after-erase promise. P3
must prevent a late response from restoring recipient, granting access or exposing
a redirect. P2's transport counter tests do not substitute for that application
proof.

## Remote facts and verification boundaries

Actual payment normalization always supplies exact selected identity and the
separate receipt-registration status (unknown for absent/future values). It
verifies fetched recipient shop/test mode, closed statuses, UUID, exact RUB amount,
order metadata shape, compatible paid status and provider timestamp. Unknown
income keeps fee null; known zero fee remains zero, and impossible income>gross
refuses. Succeeded/canceled responses need no confirmation URL; P3 maps absent
pending URL to unconfirmed instead of inventing one.

Refund GET preserves the original exact provider timestamp string, including
nanoseconds, exact ID/payment ID/amount and receipt status. Its configured-client
identity alone does not prove a refund's original ownership: P3 must verify its
original payment through `getPayment` and immutable intent/payment identity.
Webhook verification already performs refund GET then original payment GET and
compares original claim ID/amount/payment/time; source failures make zero calls.
No refund-create or payout API exists here.

Primary evidence: [YooKassa OpenAPI](https://yookassa.ru/developers/using-api/openapi-specification),
opened2026-12-09; the independently acquired frozen YAML under the private run
directory was read for ReceiptData.internet, service item and receipt-registration
fields. This is API-shape evidence, not actual Tarelka merchant/fiscal readiness.

## Scoped implementation verification

Actual Node22 focused run:39 unit tests passed (including14 new provider groups).
Real isolated PostgreSQL run:32 tests passed across the new13 provider scenarios,
the13 accepted P1 domain tests and6 migration checks. New cases count actual
injected adapter calls, including both erase orders, post-admission expiry,
observed account-lock contention, frozen retry, known-ID GET-only recovery,
wrong shop/environment/order/amount and concurrent double-consume. The native
loopback HTTP fixture separately exercises real chunked overflow and a stalled
response body; all other provider responses are injected without external calls.

Guard mutation controls produce behavioral failures when removing the byte cap,
stretching the original body deadline (measured about5s instead of under1s), or
allowing a token to be consumed again. Restored source passes; before/after hashes
match. The final concurrent consume probe observes one success and one refusal,
and the deliberate missing-consume variant permits the second call and fails.

API build, full root typecheck, scoped lint, OpenSpec strict, DZ static skill
layout and official p-replicator traceability/report-revision/criterion-scenarios
checks passed. Whole-feature completion/review gates are not claimed: P3/P4 and
shared integration are still required. Test commands, exact source revision,
full-unit count, private logs and all unrun/live limits are in the terminal P2
receipt. There is no physical S3/browser/provider/fiscalization/deployment proof
from this unit and no claim that a simulated receipt was delivered or registered.
