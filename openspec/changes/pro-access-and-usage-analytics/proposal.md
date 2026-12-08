# Pro access and service analytics

Owner requested on 2026-12-08: first fix Pro escalation limits and canceled paid-period access, then add actual model usage/cost and Pro/payment/Lenta funnel reporting.

## Acceptance

- API and worker use the same paid entitlement: active or canceled with a future paid-period end; refunded/expired/past-due do not grant access. Cancellation stops renewal and checkout cannot charge again during the remaining paid period.
- Worker uses the configured Pro ceiling for retries and escalation; atomic personal/IP/global/escalation counters remain enforced.
- Persist each model attempt, including failures and unknown usage, separately from food/nutrient results; record provider tokens and reported USD cost without assuming missing values are zero.
- Record Pro views/checkout and Lenta stages without storing addresses, product selections, photos, prompts, or generated basket/invitation links in analytics. Successful payments and renewals come from the verified payment ledger; demo transactions are reported separately.
- Owner-only report shows a bounded date range, coverage of metering, cost per scan, conversion denominators, repeat payments, and Lenta usage. Anonymous/non-owner requests must not access the report.
- Tests cover paid cancellation/expiry/refund, actual worker escalation, concurrent caps, provider usage validation, deduplication, report arithmetic and authorization.

No pricing changes, live payment activation, assumed affiliate revenue, or private business conclusions are part of this change.
