# PWA runtime — logical model, algorithms and API

PLAN, not code. Complete role map is in README. Existing actor resolver remains source of truth.
All times are UTC Timestamp unless explicitly local; all rows below have `id: UUID` and
`created_at: Timestamp`. UUIDs in API responses are display references, never authorizers.

## Data Structures

This is the single field/enum dictionary; Architecture maps it to storage, not a second schema.

| Entity | Fields beyond id and created_at |
|---|---|
| PwaInstallation | install_token_hash: hex64 UNIQUE; device_session_id: UUID FK; account_id: UUID? snapshot; generation: bigint≥1; state: unbound/active/revoked; endpoint_digest: hex64? UNIQUE when non-null; secret_ciphertext: bytes? (endpoint,p256dh,auth encrypted together); secret_key_id: text?; secret_nonce: bytes?; secret_tag: bytes?; subscription_expires_at: Timestamp?; vapid_key_id: text?; last_client_seen_at: Timestamp; revoked_at: Timestamp?; purge_after: Timestamp? |
| PwaPreference | installation_id: UUID UNIQUE FK; version: bigint≥1; enabled: boolean default false; timezone: IANA string; quiet_start: HH:mm; quiet_end: HH:mm; paused_until: Timestamp?; show_remaining: boolean default false; selected_at: Timestamp? |
| PwaSchedule | installation_id: UUID FK; category: lunch/dinner; enabled: boolean default false; local_time: HH:mm; next_due_at: Timestamp?; last_admitted_at: Timestamp?; UNIQUE(installation_id,category) |
| PwaDispatch | payload_snapshot: TypedPushPayload? (closed≤512bytes, null before admission); payload_snapshot_at: Timestamp?; installation_id: UUID FK; category: lunch/dinner; local_date: YYYY-MM-DD; binding_generation: bigint; preference_version: bigint; scheduled_at: Timestamp; expires_at: Timestamp; status: queued/leased/sending/accepted/skipped/failed/delivery_unknown; attempts: integer0..3; not_before: Timestamp; lease_owner: UUID?; lease_fence: bigint≥0; leased_until: Timestamp?; admitted_at: Timestamp?; completed_at: Timestamp?; terminal_reason: closed enum?; UNIQUE(installation_id,category,local_date) |
| PwaMutationReceipt | installation_id: UUID FK; device_session_id: UUID FK; binding_generation: bigint; method: POST/PUT/DELETE; route: bootstrap/opt-in/preferences/subscription; idempotency_key: UUID; request_hash: hex64; status_code: integer; response_snapshot: JSON safe metadata only; expires_at: Timestamp; UNIQUE(installation_id,device_session_id,method,route,idempotency_key) |

`terminal_reason`: revoked/stale_preferences/expired/quiet/paused/cooldown/daily_cap/
subscription_expired/provider_gone/provider_auth/provider_rejected/retry_exhausted/
network_unknown/lease_lost/erased/disabled. No free-text provider body/error in DB/log.
Ciphertext is AES-256-GCM, AAD=`installation.id|generation|vapid_key_id`; keyring only server env.
An active subscription requires all cipher/key metadata and no revoked_at; unbound/revoked
requires null secret/digest/expires/key IDs. `account_id` nullable means anonymous, not missing
ownership: device_session_id is always required. Account and generation match are rechecked.

## Core Algorithms

### Algorithm: InstallAndPublicShell
REQUIREMENT: `FR-pwa-reminders-runtime-1`
REQUIREMENT: `NFR-pwa-reminders-runtime-1`
REQUIREMENT: `AC-pwa-reminders-runtime-1`
REQUIREMENT: `AC-pwa-reminders-runtime-8`
REALISES: SC-PWAR-1, SC-PWAR-8
INPUT: browser capabilities, current display mode, request URL/method, build public allowlist.
OUTPUT: guidance, public cache response, neutral offline page or unmodified network response.
STEPS:
1. Render observed browser/standalone/install-event capability; IF iPhone browser THEN show
   Share/Home Screen (+Safari26 toggle); ELSE IF real deferred event exists THEN offer its prompt;
   ELSE show browser instructions/continue. Never persist an installed=true assertion from click.
2. Register versioned `/sw.js` over HTTPS; do not request notification permission.
3. SW fetch: IF non-GET, cross-origin, query, denied private path or RSC headers THEN bypass cache
   reads AND writes; RETURN network/no-store failure (navigation failure may use public offline.html).
4. IF URL is exact allowlisted immutable public static URL THEN cache-first with same-origin200
   response only, no redirect, opaque response, Set-Cookie or private/no-store directive; RETURN.
5. ELSE network-only. IF navigation offline THEN RETURN static offline.html with no identity.
6. Activation deletes only known previous n4-public cache versions; no automatic skipWaiting takeover
   during upload/auth. UI asks for ordinary reload when an update waits; RETURN observed state.
COMPLEXITY: O(1) lookup; O(a) activation for bounded own cache versions/assets.

### Algorithm: AuthorizeOptInOrPreference
REQUIREMENT: `FR-pwa-reminders-runtime-2`
REQUIREMENT: `NFR-pwa-reminders-runtime-2`
REQUIREMENT: `AC-pwa-reminders-runtime-2`
REQUIREMENT: `AC-pwa-reminders-runtime-9`
REALISES: SC-PWAR-2, SC-PWAR-9
INPUT: current session/install cookies, exact Origin, strict body, expected generation/version, UUID key.
OUTPUT: sanitized committed preference/subscription state or explicit4xx/503.
STEPS:
1. onRequest existing limiter → PWA limiter → exact Origin/Fetch-Metadata + JSON before parse;
   bodyLimit8192 before schema; IF fail THEN RETURN without writing receipt/subscription.
2. Resolve cookie actor, current install cookie hash and ownership; IF absent/foreign THEN401/404.
   Validate all fields, supported zone, times, bounded endpoint/key encoding and expected integers.
3. Before server subscription persistence/send, normalize URL and enforce code-owned policy
   webpush-providers-20261209-v1 membership AND validated env-selected subset from03. Unknown
   public HTTPS host stays rejected even if environment lists it; no DNS/HTTP call on policy refusal.
   Invalid/empty/missing/unmapped selection refuses live startup/capability, never default-all.
   On client, prepare capabilities/SW/choices before enable; IF disabled/unsupported/denied/no explicit
   categories+time+zone confirmation THEN RETURN disabled state without OS prompt or subscription.
   Direct enable gesture requests permission; IF not granted THEN RETURN; subscribe userVisibleOnly.
4. Begin transaction and lock full order from03. Re-read actor/account status and current generation;
   IF identity changed/erasing THEN RETURN409 by rollback. No asserted owner accepted from body.
5. IF request receipt exists AND current generation still matches its post-write generation THEN
   same request_hash returns sanitized snapshot; different hash→409. Stale receipt→409, never old state.
   IF receipt count100/installation/rolling24h reached THEN429, no new receipt.
6. Opt-in: IF old binding revoked/mismatched THEN require confirm_rebind=true and current expected
   generation, clear prior secret/jobs and increment generation. Endpoint digest conflict with another
   installation→409 subscription_conflict; never transfer by endpoint or disclose its owner.
7. Write encrypted secret with current AAD, current session/account snapshot, active state, chosen
   preferences/schedules; increment version and compute only next future due. User remains anonymous
   if actor anonymous. Store safe receipt atomically; RETURN200 state without endpoint/keys.
8. Preferences-only never silently enables a revoked/absent subscription; optimistic version conflict409.
   After any failure to persist newly created browser subscription, unsubscribe it locally; leave off.
COMPLEXITY: O(1) indexed owner/receipt; O(2) schedules; encryption bounded8KiB.

### Algorithm: RevokeIdentityAndCleanup
REQUIREMENT: `FR-pwa-reminders-runtime-4`
REQUIREMENT: `AC-pwa-reminders-runtime-4`
REQUIREMENT: `AC-pwa-reminders-runtime-10`
REALISES: SC-PWAR-4, SC-PWAR-10
INPUT: session/identity mutation or cleanup deadline; installation IDs resolved on server.
OUTPUT: committed revoked generation, cleared material, cancelled future sends and normal auth outcome.
STEPS:
1. R3 first audits/refactors actual callers before installing the hook: completeRegistration holds
   pending-registration row and hash-ordered issuing/consumer sessions before INSERT account;
   email login holds target account before create/reuse session; browser Telegram holds challenge
   advisory/claimed row before finishTelegramLogin account/replay/session work. The hook cannot
   retroactively reorder these. Target ordering and preserved proof/replay rollback flow are in03.
   After this caller refactor, start auth/consent transaction with global budget lock FIRST, then
   resolved existing current/target accounts ascending, sessions ascending, installations ascending.
   Recheck account/session under lock. Current global lock serializes identity paths; no present
   deadlock is claimed and no new lock is acquired before the budget gate.
2. BEFORE account_id mutation, revoke all affected installations by device_session_id and, on
   erasure/withdrawal, account snapshot too. Increment generation, null digest+cipher/key metadata,
   disable preference/schedules, next_due=null, mark queued/leased skipped(revoked); purge receipts
   that could replay old state. Existing sending row is not resent and may finish its previously
   authorized meal/optional quota snapshot within15min, never health/identity; revoke-first yields0network.
3. Continue existing linkSessionToAccount/logout/registration-confirm/Telegram/erasure behavior in
   SAME transaction; preserve budget merges, diary ownership and explicit partner source precedence.
   IF rollback THEN all revocation and identity change roll back together. No new lock after dispatch.
4. Browser observes auth-state-changed, visibility return and focus; clears old memory views and
   attempts best-effort unsubscribe, but server revoke is authoritative. Re-enable requires new opt-in.
5. Cleanup each minute batch100: expire jobs, convert sending older than30s to delivery_unknown
   without resend; wipe endpoint if browser expiry reached or last_client_seen_at older90d. Push sends
   do not extend client_seen. Revoke active state then delete tombstones/dispatch after30d, receipts24h.
   Erasure immediately deletes PWA receipts/dispatch/preferences/schedules/installations in bounded
   batches before existing final erased commit; never waits30d and respects parent72h deadline.
6. RETURN terminal counts/enums only. Permission denied/changed is reconciled on app open; no reliable
   OS revocation callback is assumed. Null browser expiry uses own90d deadline, not infinite retention.
COMPLEXITY: O(b) bounded100 cleanup rows or affected erasure rows paginated; no external I/O under locks.

### Algorithm: ScheduleAndClaim
REQUIREMENT: `FR-pwa-reminders-runtime-5`
REQUIREMENT: `AC-pwa-reminders-runtime-5`
REALISES: SC-PWAR-5
INPUT: UTC now, current preference/schedule, active installation, transport mode.
OUTPUT: unique expiring dispatch or skip and next future due.
STEPS:
1. IF mode disabled THEN do not enqueue; existing overdue queued/leased → skipped(disabled).
2. Each60s select at most50 due candidates using indexed next_due_at, then for each lock global/
   account/session/installation/prefs/schedule/dispatch order. Candidate scan has NO row lock that
   precedes global lock; re-read due under locks. Other workers' stale candidate becomes no-op.
3. IF disabled/revoked/actor mismatch/expired preference/pause/quiet THEN skip this occurrence,
   advance to next future chosen local time. No diary reads. DST gap skipped; fold first instant.
4. IF scheduled_at older15min THEN skip expired; ELSE INSERT dispatch ON CONFLICT on
   (installation,category,local_date) DO NOTHING; generation/version NOT in unique key.
5. Before first admission, enforce PwaSchedule.last_admitted_at≥20h ago for this exact
   installation+category, and<2 distinct event IDs for installation+UTC day derived from immutable
   original admitted_at. Lunch never starts dinner's20h cooldown. IF conflict THEN skipped.
   Advance schedule atomically, never catch up. This is a preliminary check; authoritative cap
   recheck and first admitted_at assignment are atomic in AdmitAndSend under installation lock.
6. Separately select up to50 queued dispatch candidates with not_before≤now, including existing
   retry rows even if no schedule is due. For each use the same global-first lock/recheck order,
   then CAS status→leased + owner + fence+1 +30s lease; max3 attempts. Only expired LEASED may be
   reclaimed, never SENDING. Exclude the current event from its own prior-admission cap/cooldown
   checks on retry; distinct events still count. RETURN fence and no decrypted secret yet.
COMPLEXITY: O(b log n), b≤50 per tick; per-installation counters/query cover bounded daily rows.

### Algorithm: AdmitAndSend
REQUIREMENT: `FR-pwa-reminders-runtime-6`
REQUIREMENT: `FR-pwa-reminders-runtime-3`
REQUIREMENT: `AC-pwa-reminders-runtime-3`
REQUIREMENT: `NFR-pwa-reminders-runtime-3`
REQUIREMENT: `AC-pwa-reminders-runtime-6`
REALISES: SC-PWAR-6
INPUT: leased job/fence, live valid config, current binding/preference, controlled HTTPS transport.
OUTPUT: provider accepted, explicit retry, skipped/failed/delivery_unknown; no delivered claim.
STEPS:
1. IF mode disabled THEN return0 network requests. Resolve code-owned versioned provider policy
   and env-selected nonempty subset; unknown/unmapped/missing/empty policy or member/config
   refuses live startup and available capability, including env-listed example.com. Never use
   env as trusted universe. Only NODE_ENV=test injected fixture constructor accepts local transport;
   no live/env hostname option enables it. A recognized exact-host pure policy control uses no network.
2. Before DNS/network enforce normalized exact hostname membership in BOTH code universe and
   validated selected subset (registration and send), then perform separate DNS/public-IP pin checks.
   Prepare validated endpoint/transport outside locks; do NOT prebuild a stale quota payload before
   the admission snapshot below. Request header names/options remain code-owned, never client input.
3. Transaction full lock order rechecks mode enabled, active actor/binding/generation/version,
   permission-backed opt-in, expiry/quiet/pause and lease owner/fence. IF invalid THEN skip.
   Distinct-event caps/cooldown are checked only for a first admission below, not charged on retry.
   Refresh now/UTC day from DB clock after locks (not candidate or transaction-start time).
   IF admitted_at IS NULL THEN atomically assign first admitted_at=now, check installation+category
   cooldown20h and count distinct admitted dispatch IDs on installation+UTC-date(now)<2, then set
   this category's last_admitted_at to that first timestamp. ELSE preserve original admitted_at and
   its UTC admission day; retry never adds a new event/count or overwrites last_admitted_at=now.
   A retry across UTC midnight remains charged to its original admission day, still within expiry.
   Read existing canonical budget+entitlement as one consistent query snapshot under these locks.
   For account actor use account.free_trial_budget_id only when non-null and matching session ref;
   anonymous uses its session ref. Read existing free_trial_budget row and canonical subscription
   predicate (active/canceled period>now), never account.tier guess. Missing/mismatch/invalid data
   or trialView remaining=null→omit count; paid→omit count. Inactive/mismatched actor→skip send.
   Never call ensureTrialBudget/mergeTrialBudgets or INSERT/UPDATE budget, receipts/charges, diary.
   Build TypedPushPayload from job category and fixed expiry; include free_remaining only if latest
   preference.show_remaining=true and this read proves Free/known0..10. Store bounded payload_snapshot
   and payload_snapshot_at=now; no endpoint/identity/health in it. On a permitted retry re-read current
   consent/actor/entitlement/quota and replace ONLY this latest payload snapshot (e.g. omit if now Pro),
   never change original admitted_at/day/cooldown/distinct admission count.
   Mark sending and increment network attempt count for each attempt; commit. This is
   send-admission linearization and quota snapshot point; attempts vs admissions are separate.
   No claim may replace sending, even if worker appears dead.
4. Outside transaction generate real encrypted aes128gcm/VAPID request from committed payload
   snapshot, code-owned urgency normal, TTL=min(expiry remaining,900), opaque event topic≤32chars.
   Crypto and DNS/HTTP never hold DB locks; controlled transport sends to same validated endpoint,
   using approved DNS-pinned public address and TLS hostname verification, hard10s deadline
   covering DNS/connect/response, no redirects/proxy, max8KiB response drained/discarded.
5. IF202/201/other documented2xx THEN accepted. IF404/410 THEN failed(provider_gone)+atomic revoke
   if generation still matches. IF401/403 THEN failed(provider_auth)+atomic revoke only this installation
   if its generation still matches; never retry this event or trip a global circuit from a
   user-supplied endpoint response. A foreign-key restricted subscription can return403.
   Only independently invalid local config disables all admissions. Other4xx/redirect→failed(provider_rejected). Provider body never logged.
6. IF HTTP429 returned explicitly THEN retry after parsed Retry-After (min60s, max remaining expiry),
   or backoff60s then180s when absent; max3 total, no attempt after expiry. IF provable0-byte
   pre-connect failure THEN same bounded retry. Any5xx, socket reset, timeout, response truncation,
   crash after admission or unknown write state→delivery_unknown; no retry. Disable auto library retries.
7. Persist terminal status only WHERE job/fence and installation generation still match; after erase
   missing row is safe discard. Sweep stranded sending after30s as unknown; never reclaim. A call
   admitted before revocation may already be in flight; no promise of provider/OS retraction.
COMPLEXITY: O(1) database/crypto per job plus bounded DNS/network10s; concurrency≤4.

### Algorithm: OpenFreshReminderAndBudget
REQUIREMENT: `FR-pwa-reminders-runtime-7`
REQUIREMENT: `AC-pwa-reminders-runtime-7`
REALISES: SC-PWAR-3, SC-PWAR-7
INPUT: minimal untrusted push bytes, fixed APP_ORIGIN, actual current client/session.
OUTPUT: code-owned selected meal notification with consented optional quota snapshot, fresh app state.
STEPS:
1. Before enable render exact formatter preview from selected category and fresh auth/me known Free
   count only if show_remaining checkbox checked; Pro/null/error/session_reset_required→no number.
   Label the snapshot/lockscreen visibility, never use fictitious3/10 without an example label. Do not
   request native permission from preview. New categories and quota visibility require explicit choice.
   SW strict-validates TypedPushPayload below; stale/malformed/extra fields→reject. Format title/body/
   icon/tag locally; never fetch identity/nutrition/budget from push and never render supplied body.
2. On click ignore all payload URLs/actions; close notification. Navigate an existing same-origin
   WindowClient to fixed `${APP_ORIGIN}/?reminder=1` BEFORE focus; if navigation fails or returns null,
   openWindow the same fixed entry, never focus stale result/diary/settings content as success.
   No arbitrary URL accepted. Sending an invalidation message is best-effort, never auth proof.
3. App entry/visibility/focus/auth-event clears old question/remaining and obtains auth/me no-store;
   then GET pwa/current. If auth fails show retry, never previous count or previous user content.
4. `prompt_category` comes only from latest current-generation dispatch admitted≤15min ago whose
   owner matches live actor; missing/stale→generic welcome. URL flag alone never proves a meal.
5. IF show_remaining chosen THEN display current Free known count/unknown/exhausted or current Pro
   state. Do not copy10 into remaining, daily-refill, merge budgets or debit an attempt.
6. RETURN fresh app. OS never exposes health/identity; quota appears only from a prior explicitly
   authorized snapshot, may have changed before delivery and is replaced by fresh in-app auth/me.
COMPLEXITY: O(1) authorized requests/indexed latest-dispatch lookup.

## Push Payload and Copy Contract

TypedPushPayload has exactly required `v:1`, `event_id:UUID`, `expires_at:ISO Timestamp`,
`category:'lunch'|'dinner'`, optional `free_remaining:integer0..10`; UTF-8 JSON≤512bytes.
Reject null/string/fraction/NaN/out-of-range count, unknown version/category, duplicate JSON keys,
extra title/body/URL/actions/owner/health fields, malformed UUID/UTC-Z date, expired timestamp or
expiry>current time+15min. Server expiry is always scheduled_at+15min, never caller supplied.
Missing free_remaining means do not show quota copy; no unknown placeholder is interpreted as10.
Payload is a service-quota snapshot, never proof of current identity/permission; SW builds no URLs
from payload. Dispatch expiry stays scheduled_at+15min on retries, never refreshes to extend life.

Code-owned title: «Тарелка». Body starts category=lunch→«А что у тебя на обед?», dinner→
«А что у тебя на ужин?». Only present authorized count adds a second line:
0→«Бесплатные снимки закончились.»;1→«Остался 1 бесплатный снимок.»;
2..4→«Осталось N бесплатных снимка.»;5..10→«Осталось N бесплатных снимков.».
No free-analysis promise at0, no quota upsell for Pro, no data inferred about whether/what user ate.
One shared pure formatter contract drives preview and SW; no arbitrary server/provider copy accepted.
UI helper: «Остаток будет виден в уведомлении, в том числе на экране блокировки. Это число на
момент подготовки; после открытия покажем актуальный остаток». No quota/health/payload in logs.

## API Contracts

All paths below are NEW planned Fastify routes, same-origin cookies only (no invented Bearer token).
`POST /api/v1/auth/device` bootstraps anonymous session as today; it never creates an account.
Authorization header is not accepted for new PWA APIs. All replies include
`Cache-Control: private, no-store`, `Referrer-Policy: no-referrer`; no sensitive data in URL.
Success envelope is existing `{data,meta?}` via project `ok`; errors are
`{error:{code,message,details?}}` via `fail`. Request ID stays in existing response header/log context,
not an invented mandatory error meta. This matches `packages/shared/src/http/envelope.ts`.

| Method/path | Body / auth | Success data | Failure |
|---|---|---|---|
| GET /api/v1/pwa/capabilities | no body; cookie optional; no subscription creation |200 `{available:boolean,reason:'disabled'|'available',public_key?:base64url,vapid_key_id?:string}` |503 dependency/config fault; never private key |
| POST /api/v1/pwa/installations/current | `{}`; n4_session; exact Origin; UUID Idempotency-Key |201 newly created /200 reused `{generation,state,preference_version}`; random32byte `n4_pwa_install` cookie Secure/HttpOnly/SameSite=Lax/path=/ maxAge90d |401 no actor,409 identity conflict,422 bad body/key,429 limit,503 db |
| GET /api/v1/pwa/current | n4_session + install-cookie |200 sanitized state/generation/preference_version, preferences or null when revoked, subscription_active, prompt_category:lunch/dinner/null |401 no actor,404 absent/foreign,503 db; no endpoint/keys/account IDs |
| PUT /api/v1/pwa/current/opt-in | both cookies, Origin+UUID key; full OptIn below |200 sanitized current state, new generation/version |403 origin,404 foreign,409 stale/subscription_conflict,422 bad fields,429 cap,503 push_unavailable/db |
| PUT /api/v1/pwa/current/preferences | both cookies, Origin+UUID key; PreferenceUpdate below |200 sanitized state/version |same errors;409 no_active_subscription if enabling revoked state |
| DELETE /api/v1/pwa/current/subscription | both cookies, Origin+UUID key; `{expected_generation:integer}` |200 `{enabled:false,generation}`; repeated matching key returns sanitized committed result if actor current |same errors; never needs browser unsubscribe success |

OptIn strict body: `{expected_generation,confirm_rebind:boolean,subscription:{endpoint,
expirationTime:number|null,keys:{p256dh,auth}},preferences:{timezone,lunch:{enabled,time},
dinner:{enabled,time},quiet:{start,end},paused_until:ISO|null,show_remaining:boolean}}`.
No unknown fields. At least one category enabled, every enabled category time explicitly confirmed;
IANA zone is accepted only from runtime supported zone list and explicit UI confirmation. Times
strict24h HH:mm; quiet start=end means no quiet hours, UI labels this explicitly. Paused_until≤90d
in future or null. Preferences update `{expected_generation,expected_version,preferences:<same>}`
allows both categories off and never creates native subscription. JSON body≤8192bytes; endpoint≤2048
chars HTTPS:443, exact host recognized by code-owned webpush-providers-20261209-v1 AND env-selected
subset, no credentials/hash/query (unknown provider requiring query unsupported until review),
no literal IP, hostname ASCII validated; p256dh decodes65byte uncompressed P-256 point, auth16bytes.
expirationTime is integer milliseconds in future≤90d or null; no NaN/infinity/negative/coercion.

Install bootstrap reuses a proven existing cookie/session; first bootstrap without a proven
install cookie is the explicit exception to strict response idempotency: a lost initial Set-Cookie
may create another unbound row, with no endpoint/job/permission or account change. Limit4unbound
rows/session under its lock and24h cleanup bound this case. It never recovers an opaque token from
a stored hash or treats the request UUID as ownership. Strict receipt replay applies only after
installation proof exists, to opt-in/preferences/disable and established-cookie bootstrap.
A matching install-cookie
and the same device_session after identity revocation may retrieve only state/generation metadata
(no old preferences); this is not rebind. GET current returns revoked state with preferences=null
and prompt_category=null until a new explicit opt-in binds the current account snapshot. A different
device_session always gets404 and cannot bootstrap another installation by UUID.
 On first create where
no install cookie exists, simultaneous tabs may each create unbound row; neither can subscribe until
next roundtrip proves winning cookie. Unique active endpoint prevents duplicate active subscriptions;
losing unbound rows expire after24h. A receipt is admitted only after body+actor validation. Same
key/different body→409; stale actor/generation never gets saved old response. At most100 retained
receipts per installation/rolling24h; expiry cleanup each minute, not an unbounded archive.
Sensitive request bodies/headers are excluded from request/error logging before routing.

## State Transitions

```mermaid
stateDiagram-v2
  [*] --> Unbound
  Unbound --> Active: explicit choices + granted + server commit
  Active --> Revoked: disable / identity change / erasure / expiry
  Revoked --> Active: explicit new opt-in and generation
  Active --> Active: preference version update
```

```mermaid
stateDiagram-v2
  [*] --> queued
  queued --> leased: owner and fence
  leased --> leased: expired lease only
  leased --> skipped: revoked / quiet / expired
  leased --> sending: atomic current generation admission
  sending --> accepted: provider2xx
  sending --> queued: explicit429 or proven pre-send failure, bounded
  sending --> failed: permanent/provider auth
  sending --> delivery_unknown: timeout / reset / crash
```

## Error Handling Strategy

Validation422 is no-op; identity401/404 never reveals foreign resources; generation/version409
forces refresh; CSRF403 at origin boundary;429 exposes Retry-After not endpoint; dependency503
keeps off. Network errors map to closed enums, no raw error messages. Unknown sender status fails
closed as unknown, never success. Disabled mode advances/skips old due after restart so it cannot
release a backlog. API unavailable means no cached previous identity/budget is presented.

## Scenario Coverage

Scenarios in `01_specification.md`:10 · claimed by an algorithm:10.

Not claimed by any algorithm:
none

Claimed by an algorithm but absent from Specification.md:
none

This is a naming claim only; runtime evidence is pending independent VALIDATE/IMPLEMENT/REVIEW.
