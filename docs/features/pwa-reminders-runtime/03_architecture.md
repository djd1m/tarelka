# PWA runtime — Architecture and trust boundaries

PLAN revision after frozen NEEDS WORK report `b4dcf260`; new independent revalidation pending.
Initial audit312544a; final email-integrated R0 source is `ede56e05eddf29b82c282a421b91cd9b8caf6054`
(frontend author `dbda23f`), inspected read-only via git show. No source/schema/routes/SW/keys
changed here. New ADR candidate PWA-RUNTIME-01 and changed OS intent require fresh independent validation;
7a9b3e8 READY is historical for a07971bd… only. R0 must freeze actual final main after this new
validation; root checkpoint03a3794 is observed, not declared the eventual implementation base. Prior design validation remains unchanged and scoped to design.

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
  SW --> N[Selected meal question + opted-in Free snapshot]
  N --> F[Fixed app entry + fresh auth/me]
  W --> PC[Only versioned public static CacheStorage]
```

## Observed source seams

| Source inspected on final ede56e05 (initial312544a observations retained where unchanged) | Existing fact and consequence |
|---|---|
| `apps/web/app/manifest.ts`, `layout.tsx`, `next.config.mjs` | standalone manifest `/manifest.json`, PNG192/512, root start URL; layout is per-request nonce/headers, so caching root HTML is unsafe |
| `apps/web/middleware.ts` | final ede56e05 adds code-owned email-proof path canonicalization at APP_ORIGIN plus private/no-store/no-referrer; preserve those alongside nonce CSP/same-origin connect-src and Telegram/settings exception. Add worker-src self and narrow sw/offline exclusions without weakening email proof/privacy or wildcard connect |
| `apps/web/app/auth/auth-lifecycle.ts` | ephemeral local/BroadcastChannel invalidation already exists; reuse and extend fresh-fetch listeners, never broadcast actor/token |
| `apps/api/src/routes/scans.ts`, `session/create-device-session.ts` | requireSession resolves device/account; n4_session HttpOnly token hash; separate install token needs same secure properties |
| `apps/api/src/routes/auth-email.ts` | auth/me provides free_trial+tier; logout keeps cookie but changes session.account_id, so checking cookie presence is insufficient |
| `apps/api/src/auth/link-session-to-account.ts` | shared email/Telegram/account linking mutates same session and budgets; hook revoke BEFORE update, no duplicate login-only implementation |
| `apps/api/src/email/store.ts` | registration completion links only after email proof; PWA must reuse central link hook and not create/unverify accounts; mail disabled stays separate |
| `packages/db/src/free-trial.ts`, `scan-quota.ts` | lifetime FREE_TRIAL_LIMIT=10; lockScanBudget uses advisory(740017,1) FIRST, merges quota identities; PWA never debits/resets budgets |
| `apps/api/src/routes/account-delete.ts`, `apps/recognizer/src/consent/erasure-job.ts` | erase/withdraw use budget/account lock; API revokes immediately, worker erases PWA state before erased commit; don't retain only-session ownership and miss erased account |
| `apps/api/src/server.ts`, `bootstrap.ts`, `http/rate-limit.ts` | onRequest limiter before parse, API loops already exist; PWA privacy hook before limiter, CSRF after limiter before parse; shutdown clears timers |
| `apps/api/src/notifications/notify.ts`, `routes/notifications.ts` | existing partner financial/Telegram notifications are separate; PWA neither reuses body nor routes/changes payout semantics |
| `packages/db/migrations/018...020` | index rechecked on ede56e05: last020; coordinator reserves021 PWA and022 payments; R0 rechecks latest main before writing021, does not take022 or edit history |

## Component Breakdown

1. Install UI/manifest assets and public SW; owned web files isolated from auth/settings writers.
2. PWA API boundary/current-install preference repository; canonical logical model in02.
3. Shared identity revocation hook used by every identity and consent/erasure path.
4. Local-time scheduler, DB admission/lease/fence/outbox and bounded cleanup.
5. Real encrypted WebPush request builder plus constrained HTTPS transport and disabled/live config plus locally injected test constructor.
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

Dependency checkpoint is root-owned commit03a3794: web-push3.6.7/@types3.6.4 and security patches
Fastify5.12.8/PostCSS8.5.28 override/source-map-js1.3.0/fast-uri3.1.9+4.2.4. This docs unit does not
edit manifests/lockfile or install packages. Root reported production/clean-consumer npm audit0,
valid tree and real builder encryption instrumented0HTTP/DNS; those are root's separate evidence,
not tests rerun here and not runtime delivery proof. R0 must freeze actual final main after fresh
intent VALIDATE, confirm integrity/audit/API evidence still matches and reconcile later diffs.
Tagged3.6.7 contract remains authoritative for builder; upstream master is not a lockfile. No project
license choice is made here.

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

Direct Node documentation and some Chrome/Mozilla documentation URLs were inaccessible in the original PLAN; the revision opened
Chromium provider source and current Mozilla HTTP docs as cited in code-owned policy below;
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
`(installation_id,admitted_at)` for distinct first admissions per installation+UTC-day/latest prompt; receipt unique composite and expires_at;
installation `(last_client_seen_at,id)` and purge_after for cleanup. `generation` and `version` change
only under install row lock. First admitted_at is immutable; retry increments attempts only,
keeps its original UTC admission day and does not change category.last_admitted_at to retry time.
Cooldown20h is per installation+category, never shared lunch-to-dinner; daily limit is2distinct
event admissions per installation+UTC-day, never per retry. Retention pruning must preserve at least current/past2local days of
per-category suppression within30day dispatch retention; no dedup row is dropped inside a send window.

PWA mutation receipt is same transaction as state write. Snapshot never includes keys/cookies/account
ID or full endpoint, ≤2KiB, cap100 per installation24h. For bootstrap without cookie, session row lock
caps unbound installations at4/session and deletes >24h unbound rows. Parallel first tabs must prove
winning install cookie on a second request before activation; no native permission is assumed shared.

## Admission quota snapshot and visible content

PwaDispatch.payload_snapshot/payload_snapshot_at from02 store only the bounded typed message and
read time under existing private DB ownership/30day dispatch cleanup; no food/identity/endpoint.
First dispatch admission or explicitly permitted retry: global budget→actual actor/session/binding
locks→single consistent read of existing canonical account/session budget+subscription entitlement.
Read-only selection + pure trialView semantics only, never ensureTrialBudget/allocate/merge/debit.
Account canonical ref must exist and agree with session ref; missing/mismatch→omit count without
repair. Anonymous uses existing session ref. Partial history follows trialView (known0 allowed when
exhaustion proven, otherwise nullable). Active/canceled paid period→question only; inactive binding
skips. No diary/recognition/photo request or paid model call. Payment/FK interaction audited below.

Persist payload snapshot only after current preference.show_remaining+actor checks; build encrypt/
VAPID outside transaction after commit. A later quota charge/payment/opt-out/revoke may race already
admitted in-flight delivery: number is as-of preparation, not current lockscreen guarantee. Revoke
wins before admission→0network; admit wins→bounded previously-consented meal/optional-quota payload
can finish within original15min. Retry reauthorizes and refreshes snapshot (e.g. omit now-Pro count)
while original admitted_at/day/category cooldown/count stay immutable. Click uses fresh auth/me,
never payload count as current authority; session_reset_required recovery prevents cached A display.

## Security Architecture

**PWA-RUNTIME-01 proposed decision:** reuse global scan-budget advisory lock FIRST for every PWA
mutation, claim, revoke and completion that can touch identity. This is conservative serialization,
chosen because current auth/erasure/quota already depend on it. It is not held during DNS, encryption
request preparation or network. Candidate SELECTs before it are hints only and acquire no row locks.

Target order after global(740017,1), to be implemented by R3 in the actual CALLERS: verified
caller-local challenge/pending/token gates as explicitly reconciled below, then resolved existing
current+target account rows UUID ascending; device_session rows UUID ascending; installation rows
UUID ascending; preference/schedules (category ascending); dispatch UUID ascending; mutation
receipts. Revalidate hint IDs under global gate before row locking. NEVER acquire the global budget
lock after an account/session/install row. Unknown/new account insertion is a distinct step, not a
pretend pre-existing account lock; see caller table. PWA hooks run only after caller-held ordering
is established and before account_id/status/consent mutation, never attempt to repair held locks.

### Actual identity-caller audit and required R3 reconciliation (RV-PWAR-03)

| Actual caller on ede56e05 | Observed current lock/proof order | Required bounded R3 work before claiming target ordering |
|---|---|---|
| `email/store.ts` completeRegistration / lockSessions | Outside transaction: token/session/pending hints and cross-device password proof. Transaction: budget lock → pending row FOR UPDATE → issuing/consumer sessions ORDER BY cookie_token_hash FOR UPDATE → single-use token UPDATE → INSERT verified account → central link | R3 owns this file, not just central hook. Keep token/pending proof and consumer+issuing-session anonymity rechecks and atomic rollback. After budget/pending gate, resolve session UUIDs without row locks, lock both UUID ascending and recheck hashes/actor. A new account has no existing row to lock before those sessions; INSERT only AFTER proof/token claim as today, then attach/revoke under already-held session locks. This creation-path exception is documented, cannot be implemented as account-before-session fiction. Existing-account paths resolve/lock account(s) first. |
| `routes/auth-email.ts` login/logout | Login budget→target account FOR UPDATE→createOrReuseDeviceSession (UPDATE session row)→central link; logout budget→ensureTrialBudget/revoke email token→detach | Resolve presented session/current account under budget before first row lock, lock current+target existing accounts UUID ascending, session UUID then PWA rows; only then session touch/link/detach. Preserve KDF outside txn, active account recheck, budget merge/no reset, token revocation and rollback. |
| `routes/auth-telegram.ts` MiniApp / finishTelegramLogin | Signature/freshness outside; budget→find/insert Telegram account (FOR UPDATE if existing)→telegram_user_id+hash replay INSERT→create/reuse session→central link | R3 owns route and shared finish body. Resolve current+target IDs under budget before row locks, keep replay claim before identity/session mutation and erasing refusal. Lock existing accounts sorted then existing session; legitimate new-account creation may precede session mutation as currently, replay refusal must roll back insertion. Do not silently duplicate bypass path. |
| `routes/auth-telegram-browser.ts` challenge and finish | Challenge budget→advisory(740015,session)→session row→challenge INSERT. Finish budget→same challenge advisory→single-use challenge UPDATE→finishTelegramLogin account/replay/session steps | R3 owns both callers. Challenge advisory/row gate stays inside budget before linking; challenge/replay validation and expiry stay before identity mutation, same rollback scope. Its device_session FK can take a session key-share lock during challenge write, so R3 must inspect actual implicit locks too. Resolve/account+session-lock participants before challenge mutation where needed, preserve single-use/nonce proof, then invoke common finish with held-lock contract. A central-hook-only edit is insufficient. |
| `routes/account-delete.ts`, recognizer `consent/erasure-job.ts` | Budget→account lock/card/status phases, later erase finalization/detach | R3 owns both, gathers snapshot/session participants and applies sorted existing account/session locks before PWA revocation/deletion; keep photo purge outside locks,72h deadline and all rollback/ownership guarantees. |

R3 must ALSO audit actual money writers/FK participants on final source. Current applyPayment/
applyRefund take account FOR NO KEY UPDATE and do not take global budget lock; notification FK may
reference a different partner account. Prefer the weakest sufficient account/session row mode where
keys unchanged, preserving status/consent/write exclusion and actual delete/key-change needs. FOR
UPDATE conflicts with FK KEY SHARE while NO KEY UPDATE permits KEY SHARE; don't weaken blindly
or add budget lock to money writers as shortcut. Primary source checked2026-12-09:
[PostgreSQL16 row locks](https://www.postgresql.org/docs/16/explicit-locking.html): “will not block
SELECT FOR KEY SHARE”. Required real-DB barrier: PWA/link/erase holds A and needs B/session while
payment B reaches notification FK to A; force both orders, assert completion/intentional serialization,
correct entitlement/revocation/notification and full rollback. Existing crossed-payment and budget-gate
progress tests remain regression controls; neither alone proves this new PWA/FK interaction.

The existing global advisory budget gate already serializes the audited identity paths. This table
asserts no present deadlock. Target UUID order is future integration work; R3 must record actual
explicit/implicit locks after refactor and test both orderings at PostgreSQL barriers. If proof/token/
challenge constraints require a different caller-local order, stop and update/revalidate this contract
rather than silently claim exact ordering from a hook. No network/crypto KDF is moved under budget.

Erasure/revoke selection covers account snapshot and live session. Partner financial transactions
keep current order; PWA locks no partner/attribution/commission/subscription rows. auth/me budget
reads remain existing separate operations. Future payments022 rechecks shared seams; PWA never
changes budget/financial locking under the guise of send readiness.

### Code-owned provider policy (RV-PWAR-01)

The planned code registry `webpush-providers-20261209-v1` is the recognized universe below, exactly
three ASCII hostnames. `N4_PUSH_ALLOWED_HOSTS` selects a nonempty subset of those exact records;
no environment value creates a provider/hostname or changes the registry. A future host requires a
reviewed versioned code-policy change with primary provenance. No wildcard/suffix expansion,
parent-domain match, alias/CNAME trust, arbitrary env-added hostname or fixture/live env bypass.

| Code-owned provider ID | Exact recognized hostname | Primary evidence opened2026-12-09 | Evidence scope / policy decision |
|---|---|---|---|
| apple-webpush | `web.push.apple.com` | [Apple server preparation](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers.md): “allow access for `https://*.push.apple.com`” | Primary Apple documentation establishes the provider-controlled WebPush namespace, not a complete exact-host list. This code-owned exact member is our narrower reviewed subset; the source does NOT guarantee all Safari subscriptions use it. Actual endpoint compatibility/delivery remains A1 UNCONFIRMED; other Apple-family hosts refuse until reviewed code-policy revision. No wildcard is accepted by app policy. |
| chromium-fcm-webpush | `fcm.googleapis.com` | [Chromium tagged provider constants](https://chromium.googlesource.com/chromium/src/+/refs/tags/141.0.7390.94/components/push_messaging/push_messaging_constants.cc): “https://fcm.googleapis.com/wp/” | Primary browser source names production WebPush host and old /fcm/send path on same host. Different staging hostname jmt17/other Google hosts are excluded; /preprod/wp/ shares the recognized fcm.googleapis.com host, so host-only policy does NOT prove that path excluded. Full opaque subscription path preserved; hostname policy is not a fabricated endpoint. |
| mozilla-autopush | `updates.push.services.mozilla.com` | [Mozilla current HTTP API](https://mozilla-services.github.io/autopush-rs/http.html): “https://updates.push.services.mozilla.com/wpush/v1/...”; [Mozilla production list](https://autopush.readthedocs.io/en/stable/) | Primary Mozilla provider docs name the HTTPS send endpoint, distinct from push.services.mozilla.com WebSocket host. Dev/stage excluded. Provider may change opaque URLs: unsupported new hostname is an honest refusal until code review, not env expansion. |

Policy cases: live rejects an absent/unavailable/empty registry, unknown/unmapped policy ID/provider
record, missing/empty selection, malformed/misspelled/unrecognized host, wildcard or any subset entry
not in the registry. Never default to all providers or accept an arbitrary public HTTPS host. Invalid
live config fails startup; capability is unavailable and exposes no public key if policy is unavailable
or a running policy/config fault occurs. Disabled remains0egress. A supported exact host deselected
by valid subset is unsupported for registration/send. Public DNS/TLS alone never authorizes a host.

Validate normalized hostname membership in BOTH code registry and selected subset before DNS at
registration and again send. HTTPS only,443, no credentials/hash/query/IP literal; reject old GCM
host. Separate DNS layer resolves A+AAAA and rejects non-public/loopback/link-local/private/ULA/
multicast/mapped/reserved addresses. Pin a permitted address preserving original TLS hostname/SNI
and certificate/Host; no second resolution, redirect, proxy env or inherited pooled socket. Hard10s
covers DNS/connect/body. status/Retry-After only, drain8KiB max, payload512bytes,TTL900s ceiling.

AC9-N1 uses syntactically valid public `https://example.com/push/synthetic` outside this registry,
including an env attempt to list example.com: expect startup/capability/registration/send refusal
and0DNS/HTTP calls. AC9-P1 validates recognized exact `updates.push.services.mozilla.com` plus
selected subset entirely in-memory with synthetic data; no real Mozilla contact. DNS/private/mixed/
mapped/rebind/redirect controls stay separate. Local integration requests use only an explicitly
injected test constructor guarded by NODE_ENV=test; the live factory cannot receive that dependency
or honor any env/host bypass. NODE_ENV=test alone does not permit live endpoint-policy expansion.

Private config names (names only): `N4_PUSH_MODE=disabled`, `N4_PUSH_VAPID_PUBLIC_KEY`,
`N4_PUSH_VAPID_PRIVATE_KEY`, `N4_PUSH_VAPID_KEY_ID`, `N4_PUSH_SUBJECT`,
`N4_PUSH_ALLOWED_HOSTS`, `N4_PUSH_DATA_KEYRING`, `N4_PUSH_DATA_ACTIVE_KEY_ID`.
Only api service can receive private key/keyring; never recognizer/web/build args/image. api routes
expose public key only when all capability config valid. Keyring AES-GCM associated data from02;
retain old data decryption key until rows expire/rewrap (max90days), rotate VAPID by revoking and
explicit re-opt-in because subscriptions bind applicationServerKey. Never generate keys at startup.
Disabled mode ignores absent secrets, exposes available=false, does no live egress and no queue
accumulation. A test transport is reachable only through a locally injected fixture constructor guarded by
NODE_ENV=test. Live factory exposes no fixture option; neither mode/hostname env nor NODE_ENV alone
is a bypass, and no registered provider endpoint is contacted in fixture tests.

Request privacy hook runs before limiter/errors and forbids body, endpoint, p256dh/auth, cipher,
VAPID/data key, cookie, full IP, provider URL/body/Error.message. Logs permit event enum, reason,
counts, duration bucket, request ID; no account/installation cross-service tracking. Request logger
must not log raw URL query or malformed bodies before schema. SW stores no identity tokens.

## Reconciliation with Pseudocode

Расхождений с `02_pseudocode.md` не найдено. Сверены сущности: PwaInstallation,
PwaPreference, PwaSchedule, PwaDispatch, PwaMutationReceipt; алгоритмы: InstallAndPublicShell,
AuthorizeOptInOrPreference, RevokeIdentityAndCleanup, ScheduleAndClaim, AdmitAndSend,
OpenFreshReminderAndBudget. Logical/physical enum sets identical; required lease_fence,
admitted_at, next_due_at, digest, ciphertext metadata, bounded typed payload_snapshot and
payload_snapshot_at are present; payload/copy contract and nullable snapshot types agree with02. Account snapshot RESTRICT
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
