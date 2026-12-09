# Payments readiness — completion and release plan

Status: revised PLAN only, addressing independent NEEDS WORK findings V-PAY-01/02/03. The original validator report remains unmodified and does not become READY; a fresh independent report must evaluate this new specification SHA. No product implementation, database migration execution, provider call, email, deployment or real-money action is claimed. Baseline ede56e05eddf29b82c282a421b91cd9b8caf6054. Author self-check evidence is private; independent VALIDATE/IMPLEMENT/REVIEW are still required.

## Delivery sequence and exit gates

1. Independent requirements-validator review of five docs + OpenSpec on exact spec SHA. All AC have named SC and meaningful tests; reject any missing completeness/traceability/security floor. Revalidate the account-locked causal admission boundary, both erase orders/stale retry counters, discriminated checkout return and frozen request/return_url, plus actual byte-stream/body deadline. Adversarial challenge brief is an input, not a review result. Resolve blockers before any product change.
2. Implement P1 schema/contract, P2 provider, P3 money writers/review, P4 UI and integration owner changes under Architecture file ownership. API exports/wire fields must converge before UI integration. Preview contact/refund review/return mobile+desktop for independent review. No package install expected.
3. Run targeted unit/actual transport (chunked/multibyte/false Content-Length/stalled-body5s), isolated real PostgreSQL integration and concurrency/migration/erasure admission barriers with transport counters in both orders, browser201/200/null-URL and frozen-return_url flows, mutation red/restored-green controls. Then required full unit/integration, typecheck, lint, build and env/seam checks. A missing object-store fixture remains named, never called pass. No tests invoke live providers.
4. Independent code/security review and QE on final commit; fix blocker/high findings. Verify migration019 first-paid immutable decision, root full totals/lossless cursor and quota/email/PWA compatibility regressions. All workers provide fresh substantive terminal receipts; root validates1/1 per unit before integrating.
5. Release code in explicitly fake/disabled external mode first. Back up DB privately, quiesce monetary writers, apply022 then deploy compatible API/web; older monetary code must not run against newly reviewed partial refunds. Confirm readiness shows activation-blocked, fake clearly labeled, zero background create, private no-store, no unexpected ports. This plan grants no live activation by itself.
6. Activation is a separate named root-owned unit with concrete merchant/config/receipt evidence and existing owner authorization context checked. Never silently switch fake to live from a successful code test. No real purchase/refund/payout is part of these code gates.

## Activation prerequisites (external state, not implementation blockers)

- Owner selected “Чеки от ЮKassa” and explicitly reused Clipmkr fiscal values. Pinned donor actual confirmation: VAT1/service/full_payment; no new tax choice required. Verify actual Tarelka offer/service description and the target merchant configuration agree, without changing license/economic terms.
- Provide Tarelka-specific shop ID/secret and explicit test/live flag through protected config. Root may privately check selected merchant identity/fiscalization enabled=yoo_receipt. Do not copy donor shop/key; do not dump full environment. 21:05UTC presence-only evidence: fake, all three fields absent. Settings elsewhere/account manager statements are not a successful runtime integration.
- Confirm canonical HTTPS callback/return origin and trusted proxy/IP path. Match persisted merchant/test identity to the API response, not config alone.
- Use explicit internet=true and omit timezone/tax_system_code as documented in primary OpenAPI for this Yoo receipt service profile. No timezone/tax-regime question remains for the selected profile; actual merchant fiscalization still must be checked.
- Record owner financial retention policy and manual refund review procedure. Operator initiates provider refunds through approved provider console/process and handles partial fiscal receipt details there; app's resolution endpoint only records bounded access/commission decisions. No auto payouts.
- Authorized test-shop purchase/partial/full/refund receipt verification or live acceptance (when authorized separately by root) must name actual mode/merchant/fiscal statuses, callback and ledger evidence. Code fake fixtures cannot substitute for real provider status. Receipt registration does not prove mailbox delivery.

## Revision dispositions and release meaning

V-PAY-01 now chooses the feasible causal authorization guarantee, not physical no-POST-after-erase. The actual sender freshly locks account/intent/attempt and checks active/non-scrubbed request/epoch/generation; that admission commit alone authorizes one unextendable <=5s invocation/fetch/body budget. Erase cancels not-yet-admitted/retry generations and scrubs durable PII; an already-admitted attempt may start or complete briefly afterward, but late results cannot restore durable contact/access. Root must require actual PG barriers/counters, including a pause after intent commit and a pause after admission before invoke beyond deadline. No network under SQL TX or impossible provider recall is required.

V-PAY-02 closes exact201 PendingCheckout vs200 CompletedCheckout with null redirect for completed/held states and freezes return_url/full provider bytes independently of later configuration changes. V-PAY-03 explicitly replaces string-length response checks with streamed byte cap and one header/body deadline. These are revised contracts/future tests, not runtime fixes already made. Initial independent report at448f39c6 remains NEEDS WORK for its original SHA; archive/reference it rather than relabel it on revalidation.

After revalidation, root freezes latest integrated main at R0 before implementation. ede56e0 is this plan's audit baseline, not a claim that the final four-feature release/session_reset_required field is absent. Migration022 remains payments,021 PWA. No owner fiscal question is reopened.

## Rollback and recovery

Migration022 is forward/additive, old financial facts preserved. On failure disable external checkout and stop monetary writers before rollback; preserve refunds/resolution/audit/tombstones. Do not downgrade to old blanket applyRefund/renewal worker against new history. Prefer compatible forward fix or rollback UI/API with monetary routes explicitly disabled. Never run down-migration that drops financial evidence or repeat an ambiguous provider POST past23h. Reconciliation GET can resume known IDs; unknown creates require owner review, not a new random key. New refund after a resolved version reopens hold; old response replay cannot clear it.

## Monitoring and support

PII-free counters: create_outcome unknown/rejected, identity_conflict, stale_unbound_intent, refund_review_pending, refund_over_total, receipt_registration pending/canceled, reconciliation_unavailable, payout_held_minor. Owner sees pending review and receipt registration separately. Provider docs recommend contacting support for canceled receipt or pending beyond3days; monitor with bounded scans and durable timestamps. Never log email/body/Authorization or claim numerical health when the DB/provider status is unavailable.

## Criterion coverage

| Criterion | Test file | Test title / evidence required |
|---|---|---|
| AC-payments-readiness-1 | tests/unit/payments-readiness-config.test.ts | explicit fiscal profile controls provider request |
| AC-payments-readiness-2 | tests/integration/payments-readiness-checkout.test.ts | TG billing contact and immutable retry race |
| AC-payments-readiness-3 | tests/integration/payments-readiness-application.test.ts | verified identity grants once with exact owned state |
| AC-payments-readiness-4 | tests/concurrency/payments-readiness-refunds.test.ts | partial and full refunds preserve unrelated rights |
| AC-payments-readiness-5 | tests/browser/payments-readiness.test.ts | manual renewal and unknown outcome network flow |
| AC-payments-readiness-6 | tests/concurrency/payments-readiness-review.test.ts | versioned review hold payout erase serialization |

These are planned titles; all runtime results remain NOT RUN. Author plan gates: packaged traceability on regular-copy scoped view, OpenSpec strict, dz skills static verification and challenge brief. See private terminal plan receipt for actual command results and exact revision/SHA. Do not create a forged independent validation-report or mark implementation/roadmap done from this plan.
