# R2 state/API implementation evidence

Source commit: `1a309e4`. Coding baseline2654344; requirements baseline SHA256
`f6afee6923f5d46c2cbef5c28bb6d7c81a6270e9b44ed34d156e4b840e28c5f6`.
Root subsequently validated an R4-only401/403 amendment; R2 behavior is unchanged.
This is a scoped author implementation report, not independent final feature review.

## Implemented

Migration021 and five bounded-lifecycle tables; cookie/session-authorized state
API; strict nested schemas and provider universe/subset before DNS; validated
P-256/VAPID configuration; AES-256-GCM encrypted subscription tuple with installation,
generation and VAPID AAD; canonical authority digest for endpoint uniqueness;
optimistic preference versions and generation fences; actor/generation-bound
24hour/100receipt idempotency; bounded lost-first-cookie bootstrap exception;
revocation/erasure ports, bounded maintenance and DST future-occurrence resolver.
Wire DTOs remain the R0 shared types. Concrete integration instructions are in
`r2-state-contracts.md`. No existing shared path was edited by this unit.

## Actual checks

Node22.23.5 executable from the installed Node22 toolchain; fresh isolated
`npm ci --ignore-scripts` exit0. No production config/credentials were read.

| Check | Actual result |
|---|---|
| `npx vitest run tests/unit/pwa-state-validation.test.ts` |8passed, exit0; final rerun after final subject guard/test correction |
| `npx vitest run --config vitest.integration.config.ts tests/integration/pwa-state-api.test.ts` |27passed, exit0, real PostgreSQL16 |
| `npm test` |101files954passed,2existing FDC-dump skips, exit0; before final subject-only guard/test correction, followed by final focused8green |
| `npm run typecheck` |exit0 on final source |
| `npm run lint` |exit0 on final source |
| shared, DB, API builds via `npm --prefix <workspace> run build --workspaces=false` |all3exit0 on final source; actual tsc invocation, no workspace false-success shortcut |
| `git diff --cached --check` |exit0 before source commit |

Isolated Docker fixture: `n4-test-pwa-state-api-20261209`, loopback32781,
guarded database `n4_test`; no production schema/database touched. The real
n4_app role test proves grants independently of migration-owner privileges.
Private logs and mutation restoration hashes:
`/var/lib/tarelka/four-features-20261209/pwa-runtime/r2-evidence/`.
Initial HTTP test fixture incorrectly supplied an undefined Origin header to
light-my-request, which rejects such a fixture before HTTP dispatch. Fixed by
omitting the header; the missing-origin403 case now actually executes and passes.

The27 PostgreSQL scenarios include simultaneous same-key opt-in (one version),
optimistic concurrent updates (one winner), foreign cookie proof404, endpoint
conflict/authority aliases with full rollback, active replacement generation,
disable replay/rebind, identity+revoke rollback, inactive actor,100receipt cap,
90day/24hour/30day cleanup, nullable and browser expiry, sending non-reclaim,
immediate erasure cascade, one-connection pool progress, actual n4_app operations,
and an observed pg_stat_activity advisory wait before identity/expiry changes.
Post-lock database clock refusal is exercised after a subscription expires while
the mutation waits at the actual budget gate. No trial budget is created by
these APIs. HTTP checks exercise private early429, rate-before-invalid-JSON,
Origin/Fetch-Metadata, Bearer refusal,8KiB/no-extra/query rejection and disabled
capability with no subscription mutation. Pure AC9-N1/P1 controls instrument
DNS/HTTPS spies with zero calls; no provider is contacted.

## Guard trials

Both deliberate defects actually failed tests with exit1 and were restored in
finally, with exact original SHA256 verified; actual logs are retained.

- Remove code-owned universe membership from `selectedPushHosts`: AC9-N1 fails
  because env-listed example.com is then accepted. Restore returns green.
- Remove repository expected-generation refusal: the actual PostgreSQL active
  endpoint replacement test fails because an old request restores old binding.
  Restore returns green. Subsequent27PG tests and focused8unit tests are green.

## Remaining integration and limits

R3 must wire revocation into actual auth/consent/erasure callers after their
lock/proof audit. R4 owns queue admission, canonical read-only quota snapshot,
transport, scheduler and mode handling; R5/R6 own UI/config/bootstrap integration.
Existing migration inventory/role closed-list tests need the root integration
owner to add the new five tables. Root's independent R7 must judge all final
ACs on the integrated revision; R2 does not declare any whole feature complete.
No live DNS/provider send, permission prompt, browser subscription, user message,
physical iPhone, production deployment, email or money operation was performed.
