# Design and operational contract

## Entitlement

The shared DB query grants Pro for active or canceled subscriptions until current_period_end. Refunded subscriptions are expired by the existing verified webhook. Canceled subscriptions cannot be leased for renewal. Checkout retains the active-renewal guard and blocks canceled paid periods. The worker resolves the current session entitlement and uses the same configured N4_SCAN_LIMIT_PRO for retries and escalation; atomic quota code remains unchanged.

## Model metering

model_usage_attempt has one row per recognition:fence:call_no. A DB claim precedes the provider call; a repeated attempt ID cannot spend again. Metadata is persisted before parsing generated food content, so billed schema failures retain usage. Started, timeout and missing-response attempts retain NULL cost/tokens when unknown. Late responses remain billed even when their nutritional result is discarded. Fake attempts are excluded from live totals. Monetary precision uses PostgreSQL numeric without a fixed scale; displayed cost is provider-reported USD, not an FX estimate or a local token-price calculation.

Source: https://docs.requesty.ai/ documents usage.prompt_tokens, completion_tokens and cost (USD) for non-streaming responses. Anthropic token usage is captured too; absent cost remains unknown. No historical token/cost data is fabricated or backfilled.

## Funnel and payments

service_event stores a closed event type, deduplication hash and internal foreign keys; no addresses, food names, selections, prompts, images, contact data or generated links. Pro view is deduplicated per session/Moscow day. Lenta stages are deduplicated per session/scan, and availability stages require nonempty offers. Checkout is deduplicated by payment intent and snapshots fake/live mode. Browser events and post-action event writes are best effort and may undercount; they never block shopping/navigation/payment because of an analytics write failure.

The report reads successful, verified real-provider payment ledger rows excluding needs_review and fake. Historical payments determine first vs repeat purchase. First-payment conversion denominator is distinct real checkout accounts with no earlier real purchase; numerator is those accounts whose first successful payment follows checkout within the selected period. It is not install-to-paid conversion. Refund count refers to returned purchases whose original paid_at is inside the selected window, not refund cash movement in that window. Fake payments are shown separately.

Known cost totals use attempt timestamps. Average cost uses terminal recognitions created in the window whose every recorded live attempt has known cost, including attempts outside the window. It does not extrapolate to unmetered scans. Dates are inclusive Moscow calendar dates, maximum 93 days.

## Access, erasure and rollout

GET /api/v1/admin/analytics is owner-only and no-store. Client events require a session; Lenta events require an owned done recognition and reject extra fields/server-only stages. The owner cabinet shows 7/30/90-day reports. Account erasure explicitly nulls all new account/session/recognition/partner references in the final erasure transaction; content-free cost/event totals remain.

Migration 014 is additive. Deploy after migration; rollback application images before dropping new tables/index if rollback is needed. No live-payment mode or pricing changes are included. Regression coverage is in subscription-tier, service-analytics, provider-usage, quota/lease/payment concurrency and Lenta integration tests.
