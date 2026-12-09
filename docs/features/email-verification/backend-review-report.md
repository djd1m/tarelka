# Independent backend review — email verification
Reviewer family: codex
Spec revision: sha256:1237bd8496215f9a86a7615840111cde45d14d6d932d0020c5615de3ecef91ad
Backend reviewed: 27f0585c18bdd685074defa04c230b35fc3c1b51
Validation report sha256:891b8cdcc0c488fb76b234cdd96086eff704cf0f6d73a6d193577d6e0126b31a
Date: 2026-12-09
Scope: pinned BACKEND ONLY, isolated `/home/tarelka-email-backend-review`; no author code repaired.

**NEEDS WORK: one P1 and two P2 findings.** The central pending proof/atomic-account/legacy-access
boundaries are implemented coherently, but encoded routes bypass Origin/privacy guards and two
transport outcome cases violate the accepted fail-closed contract. This is not whole-feature review
or completion. Frontend bootstrap/CSP/settings/recovery/PWA, actual mailbox delivery and physical
iPhone remain unverified. Keep real sending disabled; no live mail, deployment or DNS work occurred.

## Findings

### EV-BR-1 — P1: bind guards to the routed auth surface, not raw request URLs

Location: `apps/api/src/email/routes.ts:14–25`, privacy and request-boundary hooks.

Fastify resolves percent-encoded static route segments, while both new guards inspect the raw URL.
`PATHS.has(request.url.split('?')[0])` therefore misses requests that reach the protected handler.
The privacy prefix has the same mismatch when the encoded character occurs before `/auth/`.

Independent actual Fastify/PostgreSQL reproductions against the frozen commit:

- POST `/api/v1/auth/%72egister`, hostile `Origin: https://evil.test`, valid JSON credentials:
  **202**, a pending challenge and a captured email, instead of403/404 with zero protected mutations.
- POST `/api/v1/auth/register/%63onfirm`, **missing Origin**, valid token and original anonymous
  issuing cookie: **201**, verified account created and session linked, instead of403.
- GET `/%61pi/v1/auth/me`, authenticated current cookie: **200** authenticated account data, with
  `Cache-Control` undefined, instead of required private,no-store; raw-prefix no-referrer is skipped too.

The confirmation still requires its valid token/context; this finding does not claim token-less account
access. Cross-origin browser exploitability depends on cookie/preflight/context policy. Nevertheless,
the exact Origin boundary and private response policy are demonstrably bypassed at the actual server,
violating FR-10/NFR-3 and AC5/AC10. Protection must cover every request the router assigns to the
protected route, including encoded spellings, before parsing/mutation. Use trusted matched route
metadata or equivalent canonical route registration, not a separately interpreted raw-path list.
Retain privacy headers even on limiter/parser/error exits; test encoded sends, both confirms, me,
missing/foreign Origin and Content-Type through actual hooks.

### EV-BR-2 — P2: persistence failure after sending must remain delivery_unknown

Location: `apps/api/src/email/routes.ts:61–67` and fallback at line41.

`mailer.send()` is awaited after issuance commit, but a rejected `store.delivery()` falls into generic
`email_unavailable` rather than the specified `email_delivery_unknown`. The UI cannot distinguish an
unconfigured/unavailable sender from a send that happened but whose outcome could not be persisted.
FR-6 explicitly requires “сбой фиксации результата — 503 unknown в UI”; AC4 covers outcome-write failure.

Reproducer: install a review-only PostgreSQL trigger rejecting `delivery_state` UPDATE, submit enabled
synthetic registration, and remove the trigger in finally. Capture accepted exactly one message;
response **503 email_unavailable** rather than **503 email_delivery_unknown**. Pending exists, no account
exists yet, and explicit confirmation using that message and issuing cookie successfully returns201.
Thus the email can be usable even though this response directs the wrong recovery classification.

Classify the post-send persistence failure explicitly as unknown while preserving pending proof,
admission and cookie. Add regression for outcome-write failures after accepted/failed/unknown transport;
do not mask database errors as completed registration or resend without admission.

### EV-BR-3 — P2: reject whitespace/control in provider IDs consistently

Location: `apps/api/src/email/mailer.ts:46–48`.

The accepted-id predicate rejects ASCII codes<=32 and DEL, but accepts Unicode whitespace/control.
Injected provider2xx JSON `{id: "receipt\\u00a0id"}` (actual U+00A0 nonbreaking space after JSON decode)
returns **accepted**, while FR-6 requires a nonempty id<=256 “без пробелов/control”. This violates the
fail-closed malformed2xx behavior and can produce an accepted response without a conforming receipt.
It does not itself verify an account or expose a secret, and normal provider UUID ids are unaffected.
Reject the full specified whitespace/control set or constrain id to a documented conservative ASCII
format; retain unknown for any malformed2xx receipt. Add Unicode-space/control boundary fixtures.

## Reproduction artifacts and exact checks

Review dependencies installed into this worktree only, using pinned Node22 PATH and
`npm ci --ignore-scripts --include=optional`; exit0. No author worktree node_modules/dist/source was
changed. All database work used the separate reviewer fixture from
`/var/lib/tarelka/four-features-20261209/email-backend-review/test-env.sh`, localhost32776/n4_test;
credential values were not printed. No extra pgcrypto setup was needed.

- `npx --no-install vitest run tests/unit/email-verification.test.ts`: **25/25 pass**, exit0.
- `npx --no-install vitest run --config vitest.integration.config.ts tests/integration/email-verification.test.ts`:
  **18/18 pass**, exit0, real reviewer PostgreSQL. Includes 5x20 pending and legacy consumes, independent
  pools/cooldown/hourly limits, KDF snapshot lock barrier, rollback trigger, transport outside TX,
  stale email/expiry, capacities and consume/resend/logout races.
- Independent adversarial checks, first run: **2pass/3fail**, exit1. Expanded run: **2pass/5fail**, exit1;
  failures correspond to the three findings above, not five distinct findings.
- Passing independent checks: anonymous issuing logout permanently invalidates pending same-cookie
  proof; application role can SELECT email tables but cannot ALTER them (SQLSTATE42501).

Full reproducible test file, retained outside Git after execution:
`/var/lib/tarelka/four-features-20261209/email-backend-review/email-backend-review-adversarial.test.ts`.
Copy into `tests/integration/` of a pinned candidate with normal test aliases and run the integration
command above on an isolated n4_test database. Review-only trigger creation/removal stays on that DB.
Logs: the same external directory contains npm-ci.log, unit.log, pg.log, adversarial.log and
adversarial-expanded.log; receipt provides SHA256 hashes. Only this report is committed.

## Substantive backend assessment

- **Proof/account atomicity:** pending is a separate table; ordinary login selects account only.
  Disabled register checks mail availability before KDF/store/session mutation. Enabled register202
  stores pending+token, never account. Foreign anonymous proof needs original password; verification
  runs outside TX. Under FIRST global lock, pending hash/email are revalidated, both sessions must
  still be anonymous, and conditional consume+unique account INSERT+shared link+pending cascade delete
  commit together. Existing partial unique email index and rollback protect competing creation. No
  original issuing-context automatic linkage after foreign completion. No active-unverified new-account
  or test-only direct-registration bypass was added.
- **Legacy and Free:** login/TG/anonymous code paths retain their existing auth policy. Migration adds
  nullable verified without backfill. Legacy verification reads account/session ownership and updates
  verified only on consume; no verify/resend budget calls. Final registration uses shared link once;
  ensureTrialBudget retains used sums and known budget union. Disabled registration and pending login
  negative checks passed. The existing email-auth test fixture now traverses real202+captured proof+201.
- **Locks/revocation:** actual lockScanBudget advisory(740017,1) remains first in new mutation TX;
  current/issuing session hashes are deduplicated and sorted, account/pending precedes tokens. Existing
  global serialization makes the existing-account-before-admission ordering safe against other
  cooperating auth/scan/erase operations. KDF/network outside TX. Logout and shared link rebind mark
  issuing tokens used permanently, including pending; request erase deletes account tokens and clears
  verified, worker repeats. Other issuing sessions are not revoked by a consuming-only logout. No
  invented server auth expiry/revoked column or diary-expiry-as-auth check exists.
- **SQL/permissions:** additive migration018 leaves applied migrations unchanged, enforces subject XOR,
  unique digest/pending email, closed purpose/delivery enum, FKs/cascade and lookup indexes; grants DML
  to n4_app without DDL. SQL parameters are used. Expiry is rechecked with DB clock at consume after
  blocking; all failures after partial writes throw into rollback. Pending hash is not an API identity.
- **Admission/capacity:** HMAC email/IP domain separation, PostgreSQL advisory keys and existing global
  lock serialize 60s/5email/30IP-prefix/5pair counters and three10000-row caps across pools. Refusals
  precede replacement/send; attempted failed/unknown delivery keeps admission. Retry-After derives
  from the first point satisfying all limits. Cleanup deletes <=100 selected roots/class with SKIP
  LOCKED in a separate TX; cascade pending deletion may remove dependent tokens. Minute timer is
  unref'ed and cleared on server close; bounded sweep also runs before issuance. Physical pending
  hash retention can lag logical24h by the bounded backlog; architecture now states this explicitly.
- **Transport/secrets/logs:** route awaits send and then outcome persistence; no detached delivery
  job/automatic queue/retry, and network spans no DB TX. Fixed HTTPS Resend endpoint, redirect:error,
  8s AbortController/Promise.race, body16KiB and four slots exist; timer/slot cleanup in finally.
  Deferred native-fetch cancellation is not a new token authority. Normal malformed2xx/non2xx/timeout
  cases passed, but Unicode id and outcome-persistence gaps above remain. API-only env reader and
  compose injection, independent HMAC key, logger value redaction and controlled route-template errors
  exclude secrets/provider body. Browser/page-level no-store and fragment behavior are outside backend
  scope; API privacy is not accepted while EV-BR-1 is open.
- **EV-V2 documentation:** actual architecture now includes Reconciliation with Pseudocode, listing
  account/pending/token/admission fields and all eight named algorithms, with browser algorithm
  explicitly assigned to future frontend. Spec and independent validation bytes remain unchanged.

## AC boundary assessment — backend portions only

This table does not mark entire ACs met and is not a feature-completion contract. Backend approval
cannot substitute for browser UI, physical device, mailbox delivery or final combined-commit tests.

| Criterion | Backend judgment | Remaining or blocking evidence |
|---|---|---|
| AC-email-verification-1 | Pending/disabled/proof core verified by PG | Register202 UI semantics unverified; Origin bypass must close |
| AC-email-verification-2 | Atomic sameaccount/pending consume and unique create implemented | Browser explicit action remains unverified |
| AC-email-verification-3 | Replay/expiry/replacement/concurrent consume verified | Final combined candidate still needs regression |
| AC-email-verification-4 | NOT MET | EV-BR-2 outcome-write unknown; EV-BR-3 malformed receipt acceptance; truthful UI unverified |
| AC-email-verification-5 | NOT MET | EV-BR-1 encoded Origin/Content-Type surface bypass; ordinary rate/capacity tests pass |
| AC-email-verification-6 | Backend emits fixed fragment link paths only | Client fragment bootstrap/return/no-TG entirely unverified |
| AC-email-verification-7 | Legacy NULL/login/no verify quota writes supported | Integrated UI regressions remain pending |
| AC-email-verification-8 | Backend foreign-context proof and CURRENT-only link supported | Safari/PWA/focus/browser and physical iPhone unverified |
| AC-email-verification-9 | Logout/rebind/erase proof and regression supported | Final concurrency/combined review still required |
| AC-email-verification-10 | NOT MET for encoded API privacy | EV-BR-1; client bundle/storage/cache/analytics proofs unverified |

Author's broader876unit/68PG/red-green results are recorded in its receipt and are not represented as
this reviewer's own runs. No broad repeat of unaffected suites was performed. No UI source, runtime
behavior, database migration file or author test was repaired by this reviewer. No completion.md,
OpenSpec implementation checkbox or roadmap was marked done. Re-review corrected source and
regressions before backend approval; then complete remaining frontend/combined gates independently.
