# Подтверждение почты — Pseudocode

Контракт PLAN, реализации и выполненных runtime-тестов здесь нет. Используется cookie, не новый
Bearer протокол. Требования/сценарии: `01_specification.md`; роли связаны один раз в его заголовке.

## Data Structures

- `account`: существующий id: UUID, created_at: Timestamp; +email_verified_at: Timestamp|null.
- `pending_email_registration`: id: UUID, created_at: Timestamp, email (normalized unique),
  password_hash (scrypt), expires_at: Timestamp. TTL24h, максимум 10000; не auth principal.
- `email_verification_token`: id: UUID, created_at: Timestamp, account_id: UUID|null,
  pending_registration_id: UUID|null; CHECK ровно одно из двух не NULL; FK cascade для pending;
  purpose='verify', email_snapshot, digest UNIQUE (SHA256 hex), issuing_session_hash,
  expires_at: Timestamp, used_at: Timestamp|null, delivery_state закрытый enum.
- `email_verification_admission`: id: UUID, created_at: Timestamp, email_hash, ip_hash (HMAC,
  отдельные domain prefixes). Имена/hash не выдаются клиенту.
- `device_session`: существующая схема/hash/cookie; никакого нового срока auth-жизни.

## Core Algorithms

### Algorithm: Configuration and request boundary

REQUIREMENT: `FR-email-verification-9`
REQUIREMENT: `FR-email-verification-10`
REQUIREMENT: `NFR-email-verification-3`
REQUIREMENT: `AC-email-verification-10`
REALISES: SC-US-004-1, SC-US-004-2
INPUT: env; HTTP request; route-specific strict schema
OUTPUT: validated config/request or explicit refusal
STEPS:
1. Validate closed mode. IF absent/empty/unknown RETURN startup ConfigError. Disabled needs no secrets;
   test requires NODE_ENV=test + injected synthetic capture; resend requires all fields + HTTPS origin.
2. Install private,no-store + no-referrer for verification HTML and ALL route responses/errors in early
   hooks, including rate/parse failures. No analytics/SW caching on auth surface; client fetch no-store.
3. Run shared onRequest limiter before parse, then strict same Origin before parse; missing/null/foreign
   RETURN403. Enforce JSON and 4096-byte route limit; parse strict schema or RETURN422/413.
4. Log only controlled route-template/request-id/status/outcome/duration; never caller/provider bytes.
COMPLEXITY: O(body bytes), body <=4096; configuration O(number of declared fields).

### Algorithm: Legacy account state and anonymous access

REQUIREMENT: `FR-email-verification-1`
REQUIREMENT: `NFR-email-verification-1`
REQUIREMENT: `AC-email-verification-7`
REALISES: SC-US-001-1, SC-US-002-3
INPUT: existing register/login/me session and additive migration
OUTPUT: real auth/verified/availability state, unchanged legacy access
STEPS:
1. Migration adds nullable verified without backfill. Do not edit applied migration011.
2. Existing login/password/TG remains existing code; pending_registration is never queried as account.
3. me reads live account status/email_verified_at; no account/email returns no verified capability.
   IF database unavailable RETURN503, UI unavailable; never invent verified/anonymous success.
4. No email verification algorithm calls budget creation/merge, linkSessionToAccount or creates auth
   principal except final new-registration algorithm explicitly below; existing permissions unchanged.
COMPLEXITY: O(1) indexed account/session reads.

### Algorithm: Atomic admission, replacement and token issuance

REQUIREMENT: `FR-email-verification-2`
REQUIREMENT: `FR-email-verification-5`
REQUIREMENT: `AC-email-verification-5`
REALISES: SC-US-001-2, SC-US-002-4
INPUT: existing active account authority OR new-registration email/password hash; normalized IP-prefix
OUTPUT: committed token-row-id + raw token in server memory, or refusal
STEPS:
1. IF mode disabled RETURN503 before issuance/session/account/pending changes. IF process in-flight
   transport bound already full RETURN503 before token replacement (a later race may still fail transport).
2. Run bounded cleanup in separate short TX (see Cleanup). Begin issuance TX; FIRST lockScanBudget:
   this is the existing global advisory lock used by register/login/logout/rebind/erase; no quota writes.
3. Acquire named capacity/email/IP/pair advisory keys in sorted stable order, then lock target account
   (existing) or pending row (new) before sessions/tokens. Capacity+admission lock is shared across
   processes, not a local Map. Existing raw email/account id always comes from resolved session/account.
4. Lock current/issuing session rows sorted by hash; recheck current account+active status or anonymous
   pending context. IF account email=NULL/verified RETURN state without admission. Invalid authority
   RETURN401/409; no mutation. For new issuance current authenticated account returns409 unchanged.
5. Compute counts by clock_timestamp sliding hour, cooldown60s, capacities each <=10000; IF denied
   RETURN429 with actual Retry-After or capacity503. No provider call and no token replacement.
6. Insert one admission. Existing: invalidate old unspent account tokens. New: verify active email is
   still free; create/update pending immutable challenge snapshot+24h, invalidating prior pending tokens.
   If no current session and new enabled registration, create ordinary anonymous cookie without budget/link.
7. Generate randomBytes32.base64url; insert digest-only token, snapshots, session hash, expiry24h,
   pending delivery. Commit; only then hand raw token to adapter (not HTTP response/log).
8. Unexpected error rolls back every mutation; do not return ordinary value after partial insertion.
COMPLEXITY: O(capped admission count + old tokens for one subject), hard caps 10000 rows/table.

### Algorithm: Resend delivery outcome

REQUIREMENT: `FR-email-verification-6`
REQUIREMENT: `AC-email-verification-4`
REALISES: SC-US-001-4
INPUT: committed issuance; validated mail config
OUTPUT: accepted/failed/unknown and 202 or 503
STEPS:
1. Build fixed origin/path#token link; plain+escaped HTML text only, no diary/photos/extra identity.
2. IF test synthetic capture absent/non-reserved recipient RETURN failed, no network. Capture is an
   injected isolated test capability, not a public HTTP token endpoint. Production cannot enter test mode.
3. IF resend acquire process slot (max4), fetch fixed HTTPS endpoint redirect:error, AbortController8s,
   bearer+JSON+Idempotency-Key=n4-verify/<row-id>. Hold NO DB TX/lock/connection during network.
4. Non2xx=>failed; transport timeout/bad/oversized response=>unknown; valid2xx id=>accepted. Cancel body
   where needed, release slot/timer in finally; do not persist provider body/raw URL/raw token.
5. Separate UPDATE delivery state WHERE row-id; a deleted/revoked row is never recreated. DB error=>503
   unknown. accepted=>202 «принято к отправке»; others=>503 «не удалось подтвердить отправку».
   All admissions remain charged; no automatic retry. Keep token usable if an unknown outcome delivered.
COMPLEXITY: O(response bytes<=16384), network duration bounded8s excluding DB availability.

### Algorithm: Existing account confirmation

REQUIREMENT: `FR-email-verification-3`
REQUIREMENT: `AC-email-verification-2`
REQUIREMENT: `AC-email-verification-3`
REALISES: SC-US-001-3, SC-US-002-1
INPUT: token; cookie current session
OUTPUT: 200 verified or 401/410
STEPS:
1. Require active current account; hash token, peek only as untrusted lookup hint. Wrong/missing subject
   RETURN410; missing login RETURN401. No GET consume and no token-based auth.
2. Begin TX; lockScanBudget FIRST → account → sorted current+issuing sessions → token. Recheck account
   active and same id, current and issuing hash rows still linked to it; do not treat diary expiry as auth expiry.
3. Conditional UPDATE token SET used_at=clock_timestamp() WHERE digest/purpose/account/email match,
   used_at IS NULL AND expires_at>clock_timestamp() RETURNING id. Exactly one row required.
4. IF not one RETURN410 without account mutation; ELSE UPDATE account verified and commit. If account
   UPDATE fails, throw/rollback consume. Concurrent resend/logout/delete are ordered by locks.
5. Return200; UI fetches me. Never merge/link session or refill Free on this path.
COMPLEXITY: O(1) indexed token and <=2 session locks.

### Algorithm: Mandatory pending registration completion

REQUIREMENT: `FR-email-verification-11`
REQUIREMENT: `AC-email-verification-1`
REALISES: SC-US-001-5, SC-US-001-6
INPUT: token, optional password, current anonymous cookie
OUTPUT: 201 registration_complete OR no account/binding
STEPS:
1. register uses Boundary+Admission+Delivery above, immediately enters check-mail UI. Disabled=>503
   before KDF/persistence; accepted=>202 verification_required, NEVER201 authenticated registration.
2. confirm requires current ordinary cookie row; missing=>401 (UI may call existing auth/device).
   Authenticated existing context=>409, no automatic logout/rebind. Token must target pending, not account.
3. Read pending+token immutable snapshot (id/email/password_hash/expiry/issuing hash). IF current hash
   differs from issuing, IF password absent RETURN428 registration_password_required without mutation; ELSE require valid original
   password and compute scrypt verification outside TX.
   Same issuing cookie proves original registration context; explicit click still required.
4. Begin TX; lockScanBudget FIRST → pending subject → sorted current+issuing sessions → token.
   Recheck snapshot unchanged, unexpired pending/token, both rows anonymous, token unspent. For foreign
   context require the successful KDF result bound to exact snapshot; reject if hash changed meanwhile.
5. Conditional consume token (one row), INSERT account with email/password_hash/verified/active using
   existing partial unique email index; conflict means full rollback and generic registration failure.
6. Call existing linkSessionToAccount for CURRENT session once, retaining existing budget-union and
   anonymous ownership rules. Delete pending and its tokens in same TX. Commit=>201, me authenticated.
7. Different issuing PWA remains anonymous and uses ordinary login to created account; no cookie copy,
   no second linkage/quota from verification. Retry consume=>410, no new account/side effects.
COMPLEXITY: KDF existing scrypt cost outside TX; O(existing link/migration rows) in final TX only.

### Algorithm: Revocation, cleanup and capacity

REQUIREMENT: `FR-email-verification-4`
REQUIREMENT: `NFR-email-verification-2`
REQUIREMENT: `AC-email-verification-9`
REALISES: SC-US-002-2, SC-US-004-3
INPUT: logout/rebind/erase/periodic tick
OUTPUT: permanent invalidation or <=100-row cleanup batches
STEPS:
1. Existing logout/rebind already holds lockScanBudget. Before account_id detaches/changes, mark all
   unspent tokens issued by that session hash used in the SAME TX. A later same-cookie login cannot undo it.
   This includes pending challenges and the shared email/TG link helper; other sessions remain untouched.
2. erase_all under existing account lock deletes account tokens and clears new verified field in its TX;
   final worker erasure repeats idempotently. withdraw_consent leaves verification unchanged.
3. Any future email change must clear verified and revoke account tokens atomically; no new email-change API.
4. Cleanup separate TX before admission/account locks and hourly: delete <=100 old admissions (age>1h),
   <=100 used/expired tokens older7d, <=100 expired pending rows with cascade; ordered SKIP LOCKED.
   Never count stale rows as free until deletion commits; capacity remains fail-closed if backlogged.
5. Late transport outcome updates existing row only; cleanup/erase does not cause token recreation.
COMPLEXITY: O(100) per cleanup class/batch; revocation indexed by issuing hash/account.

### Algorithm: Browser confirmation and PWA return

REQUIREMENT: `FR-email-verification-7`
REQUIREMENT: `FR-email-verification-8`
REQUIREMENT: `AC-email-verification-6`
REQUIREMENT: `AC-email-verification-8`
REALISES: SC-US-003-1, SC-US-003-2, SC-US-003-3
INPUT: fragment; session/me; explicit user actions
OUTPUT: truthful state and fixed internal continuation
STEPS:
1. At first synchronous client bootstrap read+clear hash via history.replaceState before ANY async or
   analytics. Keep single in-memory owner that survives StrictMode effect replay; no storage/URL/query.
   Missing token=>reopen mail/new issuance; navigation/reload deliberately loses token.
2. Obtain current me without cache. Existing verify token: login same account in SAME mounted form,
   then explicit confirm. Pending: original cookie may confirm directly; foreign cookie requires original
   registration password and ordinary anonymous device context. Wrong existing account offers logout.
   UI can select existing verify versus pending-complete without leaking token subject through public peek:
   email link has fixed code-owned path /auth/verify-email (existing) or /auth/confirm-registration (pending).
3. Never render successful registration from202. Handle unavailable/offline/limit/expired separately with
   clear new-link path. Disabled register returns before check-mail success; legacy login still available.
4. After success refresh me. Return is fixed /settings; discard any arbitrary return param. PWA focus or
   visibility=visible refreshes me using one listener lifecycle+deduped request; no derived optimistic verified.
5. Explain different-context pending completion: account is ready, return PWA and sign in normally;
   legacy sameaccount confirmation simply refreshes verified on return. No cookie transport or TG redirect.
COMPLEXITY: O(1) client state + one deduplicated me request per transition.

## API Contracts

All paths `/api/v1/auth/*`, cookie n4_session; strict JSON, same Origin, no-store/no-referrer.

| Method/path | Body | Success | Refusals |
|---|---|---|---|
| POST register | email,password | 202 data.verification_required=true,email | 503 disabled/delivery;409 email_taken/already_authenticated;422;429 |
| POST register/confirm | token,password? | 201 data.registration_complete=true | 401 no session;409 authenticated;428 password_required;410 invalid/proof;422;429;503 |
| POST email-verification/send | {} | 202 data.delivery_state=accepted | 200 already_verified;401;409 inactive/no_email;429;503 |
| POST email-verification/confirm | token | 200 data.email_verified=true | 401;410 generic_invalid;422;429;503 |
| GET me | none | existing shape + email_verified,email_verification_available | 503 dependency unavailable |

Error envelope existing `fail(code,message)`; success existing `ok(data)`. No raw token/digest or pending
id in responses. Registration link uses /auth/confirm-registration#token=; existing verification link
uses /auth/verify-email#token=; two fixed code-owned paths, same fragment policy. This refines FR-7's
existing-account path for the mandatory-registration addition.

## State Transitions

```mermaid
stateDiagram-v2
  [*] --> Anonymous
  Anonymous --> Pending: enabled register / 202 accepted
  Anonymous --> Anonymous: disabled / no writes
  Pending --> Pending: limited retry replaces challenge
  Pending --> VerifiedAccount: explicit token + issuing cookie or password
  Pending --> Anonymous: expire / no account
  LegacyUnverified --> LegacyUnverified: login without new gate
  LegacyUnverified --> VerifiedAccount: explicit sameaccount confirmation
  VerifiedAccount --> Erasing: erase_all
```

## Error Handling Strategy

Boundary/auth failures precede mutation; admission failures do not replace tokens; persistence failures
roll back; provider outcomes are recorded separately and never considered proof of email ownership.
Pending network outcome after crash is unknown. A response lost after successful completion is resolved
by me/login (account may exist); do not repeat registration expecting another account or new Free budget.

## Scenario Coverage

Scenarios in 01_specification.md: 16 · claimed by an algorithm: 16.

Not claimed by any algorithm:

none

Claimed by an algorithm but absent from 01_specification.md:

none

This proves naming linkage only; semantic review and runtime tests remain required.
