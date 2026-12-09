# PWA runtime — Refinement and verification design

All checks below are **required future checks**, not results. PLAN changes only docs. Browser
sources establish API semantics, never an actual permission, accepted request or device delivery.

## Edge Cases Matrix

| Scenario | Input | Expected | Handling |
|---|---|---|---|
| Empty input | no cookies/body/zone/time |401/404/422, no permission/write | strict schema, actor before idempotency |
| Max size |8193byte body,2049char URL, malformed keys,512+byte push |413/422 or discard, no send | transport bounds before expensive crypto |
| Concurrent access |2tabs bootstrap/2sender replicas/opt-in race | one winning cookie/binding, unique dispatch, fence | row order/global lock/active endpoint unique |
| Network failure | lost opt-in response or reset after handoff | safe request replay or terminal unknown; no automatic duplicate | idempotency and sending non-reclaim |
| Registration pending | valid pending email token but no proof | anonymous install allowed, no account bypass | existing email completion is sole account link |
| Mail unavailable | no verified sender domain | installation unchanged; email UI honest | no mail config edits or PWA email request |
| Logout to anonymous | same n4_session cookie, account_id→null | revoke old before detach, re-enable opt-in needed | common identity hook |
| A→B switch | same installcookie/session, known A UUID |404 foreign,409 stale, no A state | account snapshot+generation checks |
| Erasure vs send | sending/queued/leased coexist | revoke-first0network; admit-first bounded previously-consented meal/optional-quota snapshot may finish, never health/identity | linearized admission, immediate cipher wipe |
| Withdraw consent | reminder active without diary access | stop queued, new opt-in possible without diary consent | conservative revoke, separate permissions |
| Browser permission changes | denied in OS while server active | reconcile on next open, no fake enabled | getSubscription/permission + server deactivate |
| Null expiry | browser expirationTime=null | own90day idle limit | sends don't refresh client_seen |
| iPhone browser | Safari normal tab | show instructions, no false WebPush support | feature detection+current Home Screen context |
| Safari26 bookmark | user disables Open as Web App | do not infer standalone from installCTA | actual window context |
| Telegram WebView | no beforeinstallprompt/PushManager | external-browser guidance and continue | no UA-only installed flag |
| DST gap/fold | chosen02:30 missing/repeated | gap skipped, fold first, max once | time resolver verified against fixtures |
| Travel/date line | zone changed, local date backwards | no catch-up;20h per installation+category,2 distinct first admissions per installation+UTC-day | unique across preference versions/generations |
| Retry across UTC midnight | same event admitted before midnight, explicit429 retry after | original admitted_at/day unchanged, attempts increases; no second daily count or refreshed category cooldown | immutable first admission under row lock |
| AC9-N1 unrecognized public host | valid https://example.com/push/synthetic even env-listed | startup/capability refuse, registration/send reject,0 DNS/HTTP calls | code-owned versioned universe before DNS |
| AC9-P1 recognized exact host | updates.push.services.mozilla.com selected in valid subset, synthetic subscription | pure policy accepts,0 real provider calls | same production policy function with no transport |
| Provider-policy invalid config | missing/empty/unmapped/misspelled/wildcard/env extra hostname | live fails startup; capability unavailable, no key | no default-all or environment-defined universe |
| Quiet across midnight |22:00–09:00 or start=end | suppress vs explicitly no quiet | local interval comparison, no reschedule |
| Budget unknown | canonical row/ref missing/mismatch or trialView nullable; preview503 | OS meal question without count, no made-up10; preview explains omission | read-only snapshot, no ensureTrialBudget/repair |
| OS quota off/on | show_remaining=false/true, known0/1/2/4/5/10 | off has no quota field/text; on exact number+Russian form,0no free promise | actual typed payload+formatter preview fixture |
| Preview truth | user toggles checkbox before enable with actual3/null/Pro | fresh actual3 only when valid+selected, otherwise no number; no native prompt | native call counter0, ordinary Free indicator unaffected |
| Snapshot race | quota charge or payment after admission | payload retains authorized snapshot; fresh click sees new state | real DB before/after barriers, no live-counter claim |
| Paid state | Pro active at snapshot or acquired before explicit retry | OS meal question only, no Free count/upsell; click fresh entitlement | canonical subscription predicate, refresh snapshot on allowed retry |
| SSRF | localhost,private IPv6,mapped,redirect,rebind on otherwise recognized host | reject before secret-bearing request | separate code-owned provider policy, DNS pin, certificate verify |
| Provider auth failure |401/403, including foreign-VAPID subscription | fail event + revoke only matching installation generation; other installations continue | no retry/global circuit/secret output |
| HTTP429 | Retry-After long/malformed | capped3 attempts within15min, min60s | validate header numeric/date; else60/180s |
|5xx/slow chunked/reset | response ambiguous | unknown, no resend,10s total abort | socket timeout alone insufficient |
| Crash after admit | process dies before/after socket write | mark unknown after stranded interval; no reclaim | loss preferred over duplicate nuisance |
| Unknown worker status | corrupt enum/unexpected outcome | fail closed, no send | CHECK + exhaustive state machine |
| Hostile click | javascript/external/encoded URL in payload | only fixed APP_ORIGIN entry | no URL field consumed |
| Focus old window | client B is open with stale A memory | current view cleared then auth refresh | navigate fixed entry; visibility/auth invalidation |
| Next RSC | headers RSC/Next-Router-Prefetch/query | network-only, not public chunk assumption | deny before cache match |
| Private photo | presigned/image optimizer/blob origin variants | never cache photo/URL | exact static allowlist, no image wildcard |
| SW upgrade | old tab uploading or confirming email | wait for ordinary reload, no forced takeover | versioned assets; no unconditional skipWaiting |
| API disabled restart | thousands old due events | skip, no catch-up backlog | kill switch checked at admission |
| Account erased | FK account snapshot still referenced | erase PWA first and finish existing job | no SET NULL anonymous resurrection |

## Testing Strategy

Unit: input schemas and limits, code-owned provider registry version/subset matcher and AC9-N1/P1
controls, invalid policy matrix, public-static matcher, private deny before lookup/write, payload limits,
fixed click routing, capability/default/denied/granted, DST resolver, quiet/pause/expiry, copy variants and strict typed payload0..10/extra-key/duplicate-key rejection,
real encrypted payload request details with test-only keys. Preview uses actual known count or
no number, never silent demo3/10; show_remaining defaultfalse and toggle has no native side effect. One negative/mutation per new security guard: replace
fixed target with payload URL; bypass cache deny; remove generation/CAS/unique; permit private DNS;
allow sending lease reclaim. Each must fail relevant assertion before restoring source.

Integration: real isolated PostgreSQL with actual transactions and barriers. Required concurrent
pairs: two claims; opt-in/endpoint collision; old receipt replay/new identity; send admission vs
logout, email-confirm central link, Telegram link, erase/withdraw; schedule edit/travel; cleanup vs
send result; retry crossing midnight with immutable admission count; lunch then dinner proving
separate20h category cooldown; quota charge/merge vs PWA; existing partner webhook/erasure interaction.
R3 caller tests include issuing+consumer session lock participants, failed token/replay/challenge
rollback, new-account creation exception and both Telegram callers; inspect explicit/implicit FK
locks, not merely central-hook SQL. No present deadlock is inferred from this future test matrix. Assert forbidden
request counter stays0 when revoke wins; if admission wins inspect actual encrypted plaintext on
local fixture for only previously opted-in quota snapshot+chosen meal, no health/identity. Assert
canonical budget/charge/receipt rows byte-identical across sender and missing-reference rows remain
missing: no ensureTrialBudget allocation/merge/debit. Test show_remaining off/on,0/known/null/Pro,
partial history, identity reset and quota-change-before/after-admission. Capture DB barriers, not
sequential mocks. Include R3 cross-actor PWA A/B/payment B→notification FK A barrier, correct lock
modes, no deadlock and no partial binding/budget/attribution/financial writes after rollback.
Sequential happy tests do not establish lock or uniqueness behavior.

Transport integration: real encrypted request generation with synthetic test keys, a local TLS
fixture or injectable request/socket factory, no browser-vendor network, no real subscription/user.
Fixture validates Authorization/aes128gcm/TTL/hostname, emits202/429/404/410/401/403/413/redirect/
5xx/slow chunks/reset; request counter proves bounded retries and unknown not resent. A test-only
adapter exists ONLY through locally injected test constructor guarded by NODE_ENV=test; no mode/
hostname environment flag, live factory option or NODE_ENV alone bypasses the production provider
universe/DNS boundary. Pure recognized-host positive control does not contact the provider. Test DNS with public/private/mixed/
IPv4mapped/rebind outcomes and matching pinned TLS names; abort DNS+connect+body at10s.

Browser E2E: real built Next HTTPS local environment, service worker+CacheStorage inspection and
native APIs stubbed for permission/subscription. No real subscribe call in QA because that contacts
vendor. Run clean profile and upgrade profile; A login/logout/B, offline and cross-tab invalidation,
RSC/photos/cache denial; denied/default/granted/unsupported; 320/375/1280px, keyboard,44px targets,
visible labels/focus. Physical install/icon Safari26 checklist may be manual with permission left off.
A physical permission/delivery test is a separate activation gate, not silently simulated as passed.

Performance: isolated DB and fake transport50due/tick,4workers,10s hanging sockets; prove no network
held advisory/row lock by concurrent quota/login finishing before fixture release. Record lock wait
and API latency distribution without inventing production SLO. Cleanup100row batches plus pagination
finish within existing72hour erasure objective. Root suite/lint/typecheck/build on integrated revision,
not per-worker success alone. No production compose/database is used.

## Test Cases

```gherkin
Scenario: Happy path selected anonymous reminder, no real provider
  Given an anonymous cookie, matching install cookie and test-only local transport
  And the user chose lunch at 12:30 in Europe/Moscow and confirmed quiet settings
  When a stubbed granted gesture produces a subscription and the due job is admitted
  Then one encrypted request reaches only the local fixture and its response is accepted
  And OS asks the selected meal question and includes actual Free snapshot only if explicitly opted in
  And the fixed app entry refreshes auth/me before showing its current count or question

Scenario: Error case logout wins before sender admission
  Given a leased generation A reminder blocked at a transaction barrier
  When logout commits its revocation and detach first
  Then the resumed sender sends zero requests and cannot reclaim the old generation
  And the same cookie as anonymous receives no cached count or personal content from A

Scenario: Ambiguous handoff is never retried
  Given a sending row and a local fixture that resets after accepting request bytes
  When the worker or process restarts and the sweep runs
  Then the row is delivery_unknown and total request count remains one
  And no status claims delivery to the user
```

## Performance Optimizations

Use indexed next_due_at/daily admission and bounded candidate recheck, no full diary scan. Public
cache is build-generated exact paths, maximum two known cache versions before activation cleanup.
No runtime greedy page precache and no generic stale-while-revalidate for API/navigation. Avoid
holding the budget lock across DNS/encryption/network; worker candidates do not prelock dispatch.

## Security Hardening

Strict exact-origin cookies and JSON, rate before parse, no trusted body IDs, point validation,
AES-GCM authenticated tuple, generation/version/fence on updates, privacy hook on parse errors,
finite versioned CODE-OWNED exact-provider policy, env-selected nonempty subset only, DNS pinning,
hard abort and no raw provider errors. A valid public hostname outside universe remains refused even
when env-listed, and missing/empty/unmapped policy refuses live capability/startup. Browser permission is
not a server authorizer. Disabled configuration test must fail if any network request is attempted.
No health diary export to notification code, no payment/Telegram-notification coupling.

## Accessibility

Semantic buttons/labels,44×44px main targets, visible keyboard focus, 320px no horizontal overflow,
aria-live status for save/error without repetitive prompts. Instructions are text, not icon-only.
Permission denial is persistent state with a normal settings explanation; no forced re-prompt.
Existing root maximumScale setting is pre-existing accessibility debt: don't claim full WCAG
conformance from44px tests; reviewer should flag independently if this integration must address it.

## Technical Debt

Global advisory lock limits throughput; optimize only after measured contention via separate ADR.
Real delivery remains unmeasured; server accepted and clicked app entry do not prove OS display.
A deliberate crash between sending commit and actual network can lose that reminder, accepted to
prevent duplicate nuisance. No guarantee of exact delivery time, uninstall detection or universal
install detection. No background silent push or health-aware suppression. OS service-quota count is supported only
by explicit show_remaining opt-in/preview; health/diary/photo/ingredients/identity stay forbidden.
