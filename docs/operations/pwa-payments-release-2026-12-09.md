# PWA and manual payment readiness —9Dec2026

Release candidate runtime source: `6ff6045c056ee1c8a484d45171b612a44ea244f2`.
Released runtime is now `6ff6045` with schema23. The pre-rollout baseline was `009051d` with schema20. No live merchant, email or OS delivery is inferred from source tests.

## Compatible rollout boundary

New schema is021 PWA state,022 payment snapshots/dispatch/refunds/resolution,023 one-active-binding-per-device-session. The existing production migration journal is20. The rollout must back up the database/configuration, stop and drain the old API monetary writers and recognizer, apply21–23, compare historical payment/commission totals, then start source-labelled compatible images. The old17→20 release script has already run and must not be reused.

An old automatic renewal/blanket-refund writer must never run against022. Recovery keeps compatible API/schema and financial facts; use a compatible forward correction or disable monetary routes. Do not drop refund/resolution history or silently infer merchant identity for legacy rows. PWA rollback additionally disables/drains the sender and, if retiring installed interception, serves the tested retirement worker at the same `/sw.js` URL. See [PWA runbook](pwa-reminders-runbook.md).

Initial external modes remain payment `fake`, mail `disabled`, push `disabled`. `APP_ORIGIN` stays `https://xn--80aaoue2am.site`. The mounted Caddy policy must preserve upstream proof-route `no-referrer`. Runtime values belong in protected operator files; no secret values are included in source or images. The pending merchant profile is not loaded by the application.

## Candidate implementation and evidence

Manual checkout freezes receipt contact/request/price/period/return URL, checks actual merchant/environment provenance and requires fresh bounded dispatch authority. Billing email is separate from authentication. Partial/full refund facts remain exact; owner decisions apply bounded cumulative access/commission corrections with version and microsecond end checks. The new background loop performs only GETs of known payment IDs, every15minutes, at most20 per pass and4 concurrent, with non-overlap and awaited shutdown. Expired subscriptions alone create no payment.

PWA offers public installation/icons/offline assets and explicit reminder preferences. Permission never starts on mount. A surviving installation cookie authorizes only retirement of its exact old binding when a session is replaced, with no identity/preferences/budget adoption. Same-session replacement preserves daily/category admission limits; independent browser sessions remain independent. Original R7 negative evidence is retained and a fresh independent review is required for acceptance.

On the combined runtime source, full unit1026passed/two existing FDC skips, typecheck and lint passed. Earlier actual built Next/native API/real PostgreSQL HTTPS browser checks covered four Chromium/WebKit profiles, manual fake purchase, exact owned return, partial refund, owner resolution and hidden owner controls for another account, with zero page errors/external requests/overflow. The independent financial reviewer reproduced premature first-paid attribution on a blocked amount mismatch; the correction was tested red→green, including later partner activation and valid purchase, and does not rewrite historical decisions.

Final combined PG/TLS tests, immutable image builds, both independent reviews and rollout/public smoke are pending at this checkpoint. Their actual outcomes will be recorded below. An unavailable isolated MinIO/S3 fixture means no new full physical-object-erasure pass is claimed; financial contact scrub and injected-store DB erasure tests cover different guarantees.

## Activation limits

The owner is awaiting their own YooKassa shop/key from the cashier owners. Real merchant fiscalization/callback/receipt acceptance is unverified. Fiscal code uses the owner-confirmed Clipmkr values: VAT1 (без НДС), service/full_payment, internet=true, with no donor merchant credentials. Real payments stay disabled until a separately recorded merchant readiness check.

Resend sending domain/From/key/HMAC are unavailable. New email registration stays proof-first and unavailable while sending is disabled; existing email/Telegram login and anonymous use remain available. Physical iPhone/native OS permission, push provider delivery and controlled click/disable acceptance are unverified. Browser WebKit/iPhone-UA tests do not establish physical-device delivery. Self-generated WebPush keys are possible; they are not an external merchant-key dependency.

## Final integration fixture corrections

The first combined23-file PG run returned220passed/two failures. One older partner fixture expected a blocked amount-mismatch purchase to establish first-paid attribution, contradicting the corrected eligibility contract. It now separately asserts that mismatch creates no decision, while a correctly funded purchase with unknown fee fixes attribution and withholds commission. The other failure came from synthetic ECDH test-key generation: OpenSSL can omit a scalar's leading zero bytes, while the strict product boundary correctly requires32bytes. The fixture now pads its scalar to32bytes. A forced real curve scalar1 probe failed before and passed after this fixture-only correction. Product key validation is unchanged.

The affected partner/financial-FK/foreign-proof-FK suites passed together after these corrections:22checks. Final combined-source actual built Next/API/PG browser replay also passed in all four profiles after the identity fix. The failed initial bundle is retained as a failure, not counted as a passing command. These corrections affect only tests and therefore do not change the immutable runtime image source.

## Accepted code checkpoint

Both fresh independent terminal reviews were consumed: payments6/6AC and PWA10/10AC accepted within fake/push-disabled local-code scope. The original PWA negative report is archived unchanged (SHA256a8581632b038fd92fc112e34a327fe749ac253d152e8e8c51dd5de47b52b3f80). Final root corrected24-file PG/TLS bundle passed234checks. All three source-labelled images built from6ff6045 and run as node; network-isolated API image probe confirms new DB proof export/maintenance and absence of old renewal code, web probe confirms worker/icons. The independent reports retain their actual scopes and failures. Production rollout/public smoke is the remaining release step, separately recorded below.

## Actual rollout

The compatible rollout completed on9Dec2026. A private database/config backup was made and the dump catalog validated. Old API monetary writers and recognizer stopped before migrations021,022,023. Historical commission count/sum and payment count/gross sum matched before and after migration. New API/web/recognizer containers use the exact source-labelled `pwa-payments-20261209-6ff6045c` images. API/web health checks pass; recognizer is running and has no separate healthcheck (an initial metadata probe incorrectly expected one, then was corrected without product changes). Public `/health` confirms DB access. External modes remain payment fake/mail disabled/push disabled; pending merchant profile stays unloaded.

Public post-release verification passed separately in Chromium and WebKit375px:11check groups per profile,12distinct groups, zero page errors. Verified public health/DB, guest availability, disabled registration503/no cookie, both nonce-first fragment-stripping proof pages/no Telegram scripts, support redirect, existing public S3-backed share JPEG, manifest/icons, private disabled push capability, root worker headers, compact settings/PWA entry and guest Pro demo mode. No horizontal overflow. Physical iPhone/native OS delivery remains untested.

Earlier combined public runs timed out on networkidle/Pro readiness or the next browser's login control. Their logs remain failed. Focused actual-public Chromium/WebKit probes confirmed200/rendered UI/no errors, then full profiles passed separately with86.8seconds between completions/start against the configured120read/30mutation per-minute edge budget (which also includes assets). Limits and product code were unchanged. The final Pro assertion uses DOM readiness and explicit application-state locators; no timeout was reclassified as a pass. Private public-smoke.json merges only the two actual successful profile records. The original failed health metadata probe and failed fixture attempts are likewise retained.

The published source and current GitHub documentation differ only in tests/operational records after runtime6ff6045; no later runtime patch was hidden behind the image label. No real merchant request, refund, payout, email or push delivery occurred during release verification. All local runners are closed.
