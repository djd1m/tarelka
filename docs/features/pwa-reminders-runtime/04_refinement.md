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
| Erasure vs send | sending/queued/leased coexist | queued/leased cancelled; in-flight neutral only | linearized admission, immediate cipher wipe |
| Withdraw consent | reminder active without diary access | stop queued, new opt-in possible without diary consent | conservative revoke, separate permissions |
| Browser permission changes | denied in OS while server active | reconcile on next open, no fake enabled | getSubscription/permission + server deactivate |
| Null expiry | browser expirationTime=null | own90day idle limit | sends don't refresh client_seen |
| iPhone browser | Safari normal tab | show instructions, no false WebPush support | feature detection+current Home Screen context |
| Safari26 bookmark | user disables Open as Web App | do not infer standalone from installCTA | actual window context |
| Telegram WebView | no beforeinstallprompt/PushManager | external-browser guidance and continue | no UA-only installed flag |
| DST gap/fold | chosen02:30 missing/repeated | gap skipped, fold first, max once | time resolver verified against fixtures |
| Travel/date line | zone changed, local date backwards | no catch-up;20h cooldown +2UTC/day | unique across preference versions/generations |
| Quiet across midnight |22:00–09:00 or start=end | suppress vs explicitly no quiet | local interval comparison, no reschedule |
| Budget unknown | free_trial partial or absent on503 | unknown/retry, no made-up10 | fresh auth/me, no SW budget reads |
| Paid state | Pro active, then expired while app background | fresh entitlement after return | no budget cache or OS numbers |
| SSRF | localhost,private IPv6,mapped,redirect,rebind | reject before any secret-bearing request | finite host config, DNS pin, certificate verify |
| Provider auth failure |401/403 | stop live sender, structured reason | no retry/secret output |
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

Unit: input schemas and limits, allowlist matcher, private deny before lookup/write, payload limits,
fixed click routing, capability/default/denied/granted, DST resolver, quiet/pause/expiry, copy variants,
crypto request details with test-only keys. One negative/mutation per new security guard: replace
fixed target with payload URL; bypass cache deny; remove generation/CAS/unique; permit private DNS;
allow sending lease reclaim. Each must fail relevant assertion before restoring source.

Integration: real isolated PostgreSQL with actual transactions and barriers. Required concurrent
pairs: two claims; opt-in/endpoint collision; old receipt replay/new identity; send admission vs
logout, email-confirm central link, Telegram link, erase/withdraw; schedule edit/travel; cleanup vs
send result; quota charge/merge vs PWA; existing partner webhook/erasure interaction. Assert forbidden
request counter stays0, no deadlock and no partial binding/budget/attribution writes after rollback.
Sequential happy tests do not establish lock or uniqueness behavior.

Transport integration: real encrypted request generation with synthetic test keys, a local TLS
fixture or injectable request/socket factory, no browser-vendor network, no real subscription/user.
Fixture validates Authorization/aes128gcm/TTL/hostname, emits202/429/404/410/401/403/413/redirect/
5xx/slow chunks/reset; request counter proves bounded retries and unknown not resent. A test-only
adapter may bypass private-address denial ONLY as injected test dependency, never env flag/live
allowlist; production constructor cannot receive fixture bypass. Test DNS with public/private/mixed/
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
  And OS copy is neutral and the fixed app entry refreshes auth/me before the meal question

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
closed endpoint policy, DNS pinning, hard abort and no raw provider errors. Browser permission is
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
install detection. No background silent push, health-aware suppression or lockscreen budget mode.
