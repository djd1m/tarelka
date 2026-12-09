# PWA runtime — Architecture and trust boundaries

PLAN against `312544a`; no schema/routes/SW/keys deployed. New ADR candidate PWA-RUNTIME-01 below
requires independent VALIDATE. Prior design validation remains unchanged and scoped to design.

## Architecture Overview

Style: **Hybrid / existing distributed monolith**. Six existing product services remain. A bounded
scheduler/sender module runs in the existing Fastify api process beside current cleanup/renewal
loops; it never uses the model worker or Telegram partner notification path. This avoids granting
recognizer a new push secret and avoids a seventh service. In-process module boundaries do not
claim OS-level isolation: the api process has sender secrets, web/recognizer do not.

```mermaid
flowchart LR
  C[Browser / Home Screen] --> W[Next web: install/preferences/current budget]
  C --> A[Fastify API: cookie actor and PWA boundary]
  W --> A
  A --> D[(PostgreSQL: PWA state and dispatch)]
  S[API-hosted scheduler + real sender CODE] --> D
  S --> P[Browser-vendor Push Service, disabled until configured]
  P --> SW[Public-only Service Worker]
  SW --> N[Neutral OS notification]
  N --> F[Fixed app entry + fresh auth/me]
  W --> PC[Only versioned public static CacheStorage]
```

## Observed source seams

| Source inspected on312544a | Existing fact and consequence |
|---|---|
| `apps/web/app/manifest.ts`, `layout.tsx`, `next.config.mjs` | standalone manifest `/manifest.json`, PNG192/512, root start URL; layout is per-request nonce/headers, so caching root HTML is unsafe |
| `apps/web/middleware.ts` | nonce CSP and same-origin connect-src, Telegram exception only/settings; add explicit worker-src self, narrow matcher exclusions for sw/offline, never unsafe-inline script/wildcard connect |
| `apps/web/app/auth/auth-lifecycle.ts` | ephemeral local/BroadcastChannel invalidation already exists; reuse and extend fresh-fetch listeners, never broadcast actor/token |
| `apps/api/src/routes/scans.ts`, `session/create-device-session.ts` | requireSession resolves device/account; n4_session HttpOnly token hash; separate install token needs same secure properties |
| `apps/api/src/routes/auth-email.ts` | auth/me provides free_trial+tier; logout keeps cookie but changes session.account_id, so checking cookie presence is insufficient |
| `apps/api/src/auth/link-session-to-account.ts` | shared email/Telegram/account linking mutates same session and budgets; hook revoke BEFORE update, no duplicate login-only implementation |
| `apps/api/src/email/store.ts` | registration completion links only after email proof; PWA must reuse central link hook and not create/unverify accounts; mail disabled stays separate |
| `packages/db/src/free-trial.ts`, `scan-quota.ts` | lifetime FREE_TRIAL_LIMIT=10; lockScanBudget uses advisory(740017,1) FIRST, merges quota identities; PWA never debits/resets budgets |
| `apps/api/src/routes/account-delete.ts`, `apps/recognizer/src/consent/erasure-job.ts` | erase/withdraw use budget/account lock; API revokes immediately, worker erases PWA state before erased commit; don't retain only-session ownership and miss erased account |
| `apps/api/src/server.ts`, `bootstrap.ts`, `http/rate-limit.ts` | onRequest limiter before parse, API loops already exist; PWA privacy hook before limiter, CSRF after limiter before parse; shutdown clears timers |
| `apps/api/src/notifications/notify.ts`, `routes/notifications.ts` | existing partner financial/Telegram notifications are separate; PWA neither reuses body nor routes/changes payout semantics |
| `packages/db/migrations/018...020` | recent email/partner/calendar migration numbering is shared; reserve next number after integration, not guessed duplicate021 |

## Component Breakdown

1. Install UI/manifest assets and public SW; owned web files isolated from auth/settings writers.
2. PWA API boundary/current-install preference repository; canonical logical model in02.
3. Shared identity revocation hook used by every identity and consent/erasure path.
4. Local-time scheduler, DB admission/lease/fence/outbox and bounded cleanup.
5. Real encrypted WebPush request builder plus constrained HTTPS transport and disabled/test/live config.
6. Existing API process bootstrap/shutdown integration and web settings bridge by single integrator.

## Technology Stack

| Layer | Technology | Rationale |
|---|---|---|
| Frontend | Existing Next.js15/React/TypeScript | Keep one browser/PWA/Telegram client; reuse established settings style |
| Backend | Fastify Node22 | Existing session/rate/CSRF conventions, one source of actor |
| Database | PostgreSQL16 via current pool | Atomic identity/outbox transitions and unique indexes; no Redis |
| Cache | SW CacheStorage public build allowlist only | No personalized SSR/RSC or photo retention |
| Queue | Durable PwaDispatch + short lease/fence | Current deployment supports DB workers; no new broker |
| Infrastructure | Existing api/web/db/proxy services | No new public port, service or production mutation in PLAN |
| Crypto/transport | web-push request generation + Node HTTPS | Real standards sender CODE with DNS pinning/hard abort; no custom WebPush crypto |
| Local-time engine | Intl IANA zone data + tested occurrence resolver | Implement bounded search around UTC candidate, verify actual instant mapping; no server timezone assumption |

Dependency selection: candidate pinned `web-push@3.6.7` has tagged request-builder source and Node≥16
support; upstream master currently declares4.0.0, so master documentation is not a lockfile.
Unit R0 MUST verify published package integrity, security audit and tagged API on Node22; select a
maintained exact patch/minor within same generateRequestDetails contract, update this plan if contract
changes, and lock transitive integrity. No package is installed by PLAN. Dependency release/licensing
changes are not silently inferred; no project license choice is made here.

## External Dependencies

Capabilities opened with web tool on2026-12-09; short quotations within source limits. These are
capability citations, not reachability/device/delivery proof. No source was cryptographically signed;
no FETCH_VERIFIED/issuer assertion is made for browser-tool acquisition.

| Capability needed | Provider / API | Evidence, checked2026-12-09 | Verdict | Requirements relying on it |
|---|---|---|---|---|
| Home Screen Web Push with direct gesture on iOS16.4+ | Apple WebKit | [WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/): “in response to direct user interaction”; notifications appear on lock screen | CONFIRMED | FR1,FR2,FR3 |
| User controls Home Screen launch in Safari26 | Apple WebKit | [Safari26](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/): “Open as Web App” | CONFIRMED | FR1 |
| Feature detection rather than universally callable install event | MDN browser API docs | [Installability](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable): “beforeinstallprompt event” in browser-specific context | CONFIRMED | FR1 |
| Subscribe with visible effect and application server public key | Browser Push API / W3C | [MDN subscribe](https://developer.mozilla.org/en-US/docs/Web/API/PushManager/subscribe): “userVisibleOnly”; [W3C Push](https://w3c.github.io/push-api/): “delivered to a Service Worker” | CONFIRMED | FR2,FR6 |
| Permission outcomes and user interaction | Browser Notifications API | [MDN](https://developer.mozilla.org/en-US/docs/Web/API/Notification/requestPermission_static): “granted”, “denied”, “default” | CONFIRMED | FR2 |
| Subscription may have unknown expiry; unsubscribe is asynchronous | Browser PushSubscription | [MDN expiry](https://developer.mozilla.org/en-US/docs/Web/API/PushSubscription/expirationTime): “or null otherwise”; [unsubscribe](https://developer.mozilla.org/en-US/docs/Web/API/PushSubscription/unsubscribe): “Promise” | CONFIRMED | FR4,NFR2 |
| Focus existing window is UI focus, not authentication | Browser ServiceWorker WindowClient | [MDN](https://developer.mozilla.org/en-US/docs/Web/API/WindowClient/focus): “gives user input focus to the current client” | CONFIRMED | FR7 |
| Cache lifecycle retains data until app cleans it | Browser ServiceWorker | [MDN](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers): “contents of the cache are kept until you clear them” | CONFIRMED | NFR1 |
| Encrypted request generation without sending | web-push tagged Node library | [v3.6.7 source](https://raw.githubusercontent.com/web-push-libs/web-push/v3.6.7/src/web-push-lib.js): “without sending a push notification”; [README](https://github.com/web-push-libs/web-push): “generateRequestDetails(pushSubscription, payload, options)” | CONFIRMED | FR6 |
| Message encryption and server identification | IETF WebPush | [RFC8291](https://www.rfc-editor.org/rfc/rfc8291.html): “confidentiality and integrity”; [RFC8292](https://www.rfc-editor.org/rfc/rfc8292.html): “signed token” | CONFIRMED | FR6,NFR2 |
| Expiry/capability endpoint and accepted≠delivery | IETF HTTP WebPush | [RFC8030 §5.2,7.3](https://www.rfc-editor.org/rfc/rfc8030.html): “MUST include the TTL”; expired subscription send returns404; use404/410 retirement, not assumed permanent validity | CONFIRMED | FR5,FR6,NFR3 |
| HTTPS request abort/pinned lookup support | Node22 core | [HTTPS](https://raw.githubusercontent.com/nodejs/node/v22.x/doc/api/https.md): “customize how TLS connections are established”; [HTTP](https://raw.githubusercontent.com/nodejs/node/v22.x/doc/api/http.md): “AbortSignal” | CONFIRMED | FR6,NFR2,NFR3 |
| Actual delivery from deployed host to opted-in iPhone/Android | Browser vendor push service and device | No live request, credentials or physical device permission/delivery test was authorized for PLAN | UNCONFIRMED | LIVE-ACTIVATION only; excluded from code acceptance, blocks enabled delivery claims |

Direct Node documentation and some Chrome/Mozilla documentation URLs were inaccessible via web;
Node's primary raw22.x sources were opened instead. Unreachable Chrome/Mozilla pages are not
capability evidence; no vendor-specific undocumented endpoint hostname is silently added.
Reliability: opened primary specifications/vendor/library docs high; applicability to this server
unknown until controlled measurement. Research objective was remaining technical uncertainty,
not competitors/pricing. OODA: observed missing runtime, resolved source seams, chose minimal
service footprint, separated code tests from unmeasured outbound activation. No paid calls/signatures.

## Data Architecture

Map all five02 entities one-to-one to snake_case PostgreSQL tables, UUID PK default generation,
timestamptz, bigint versions, text enums with CHECK, JSON only safe request snapshots. Exact logical
fields/closed enums remain owned by02. `secret_ciphertext` includes endpoint and subscription keys;
only endpoint_digest supports equality, no plaintext endpoint column. FK installation→device_session
CASCADE, installation.account_id→account RESTRICT until immediate erasure hook wipes PWA rows;
child preference/schedule/dispatch/receipt installation FKs CASCADE. account snapshot cannot silently
SET NULL and become anonymous. State CHECK enforces complete active encrypted tuple vs null revoked.

Indexes: unique token hash; partial unique non-null endpoint_digest; installation account_id/session
indexes; schedule `(next_due_at,id) WHERE enabled AND next_due_at IS NOT NULL`; dispatch unique
installation/category/local_date, `(not_before,id) WHERE status='queued'`, leased_until for leased,
`(installation_id,admitted_at)` for daily cap/latest prompt; receipt unique composite and expires_at;
installation `(last_client_seen_at,id)` and purge_after for cleanup. `generation` and `version` change
only under install row lock. Retention pruning must preserve at least current/past2local days of
per-category suppression within30day dispatch retention; no dedup row is dropped inside a send window.

PWA mutation receipt is same transaction as state write. Snapshot never includes keys/cookies/account
ID or full endpoint, ≤2KiB, cap100 per installation24h. For bootstrap without cookie, session row lock
caps unbound installations at4/session and deletes >24h unbound rows. Parallel first tabs must prove
winning install cookie on a second request before activation; no native permission is assumed shared.

## Security Architecture

**PWA-RUNTIME-01 proposed decision:** reuse global scan-budget advisory lock FIRST for every PWA
mutation, claim, revoke and completion that can touch identity. This is conservative serialization,
chosen because current auth/erasure/quota already depend on it. It is not held during DNS, encryption
request preparation or network. Candidate SELECTs before it are hints only and acquire no row locks.

Exact order after global(740017,1): current+target account rows UUID ascending; device_session rows
UUID ascending; installation rows UUID ascending; preference then schedules (category ascending);
dispatch rows UUID ascending; mutation receipts. Revalidate hints after locks. Existing link helper
receives caller-held-lock contract; NEVER acquire budget lock after an account/installation row.
Erasure/revoke selection must cover both account snapshot and live session. Non-PWA partner payments
keep their existing lock order; PWA must not lock partner/attribution/commission/subscription rows
or call those transactions. Reading auth/me/entitlement follows existing mechanism separately;
no PWA transaction merges or debits quota. Future realpayments integration rechecks this seam.

Endpoint policy: live requires configured finite exact ASCII host allowlist, empty by default.
HTTPS only, port443, no credentials/hash/query/IP literal; reject deprecated GCM endpoints. Apple
primary docs mention `*.push.apple.com`, but code config uses explicit observed hosts, not wildcard
suffix bypass. Validate normalized hostname at registration and again send. Resolve A+AAAA and reject
any non-public/loopback/link-local/private/ULA/multicast/mapped/reserved address. Pin one permitted
address per request while preserving original TLS servername/certificate verification and Host;
no second unvalidated resolution, redirect following, proxy environment or inherited pooled socket.
A slow/rebinding DNS answer is bounded by the same10s abort. Return status/Retry-After only, drain
max8KiB response then abort. Enforce512byte application payload and900s TTL ceiling.

Private config names (names only): `N4_PUSH_MODE=disabled`, `N4_PUSH_VAPID_PUBLIC_KEY`,
`N4_PUSH_VAPID_PRIVATE_KEY`, `N4_PUSH_VAPID_KEY_ID`, `N4_PUSH_SUBJECT`,
`N4_PUSH_ALLOWED_HOSTS`, `N4_PUSH_DATA_KEYRING`, `N4_PUSH_DATA_ACTIVE_KEY_ID`.
Only api service can receive private key/keyring; never recognizer/web/build args/image. api routes
expose public key only when all capability config valid. Keyring AES-GCM associated data from02;
retain old data decryption key until rows expire/rewrap (max90days), rotate VAPID by revoking and
explicit re-opt-in because subscriptions bind applicationServerKey. Never generate keys at startup.
Disabled mode ignores absent secrets, exposes available=false, does no live egress and no queue
accumulation. Test mode refuses APP environment production and requires injected fixture adapter.

Request privacy hook runs before limiter/errors and forbids body, endpoint, p256dh/auth, cipher,
VAPID/data key, cookie, full IP, provider URL/body/Error.message. Logs permit event enum, reason,
counts, duration bucket, request ID; no account/installation cross-service tracking. Request logger
must not log raw URL query or malformed bodies before schema. SW stores no identity tokens.

## Reconciliation with Pseudocode

Расхождений с `02_pseudocode.md` не найдено. Сверены сущности: PwaInstallation,
PwaPreference, PwaSchedule, PwaDispatch, PwaMutationReceipt; алгоритмы: InstallAndPublicShell,
AuthorizeOptInOrPreference, RevokeIdentityAndCleanup, ScheduleAndClaim, AdmitAndSend,
OpenFreshReminderAndBudget. Logical/physical enum sets identical; required lease_fence,
admitted_at, next_due_at, digest and ciphertext metadata are present. Account snapshot RESTRICT
is a deliberate storage constraint supporting logical ownership; erasure deletes these rows first.
No alternate boolean sent/delivered field is introduced. Actual DDL/code reconciliation remains
future integration work and must rerun on final schema, not assume this doc proves migrations.

## Scalability Considerations

Tick60s, candidates50, max4 outbound requests,10s total network deadline, cleanup100rows/minute.
Indexes bound selection; each transaction one installation or explicit erasure batch with lock order.
This deliberately adds brief global serialization to existing quota/auth. Integration benchmark must
show no network-induced lock wait and no deadlock with scans/login/erasure/partner callbacks; if
contention measured, a separate ADR for finer locks is needed, never change quota lock on this task.
No production throughput/SLO measurement is claimed. One instance-local overlapping tick guard plus
DB CAS/uniques handles replicas; process SIGTERM stops admission, aborts sockets, leaves sending unknown.
