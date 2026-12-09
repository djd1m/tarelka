# R0 runtime contract freeze

Frozen source before R0: `022eeadde86d1929e17ecc94abb2106318bf4c56`.
Normative specification SHA256: `f6afee6923f5d46c2cbef5c28bb6d7c81a6270e9b44ed34d156e4b840e28c5f6`.
Independent intent validation: df7ee2738913b6cd78a3eb2bf3ff3795d8050261,
integrated in022eead; its terminal receipt was consumed before implementation.
Dependency compatibility report7314597 is integrated in3d0a217. These references
freeze a coding baseline, not a deployed or delivery-tested PWA.

## Shared wire contracts

`packages/shared/src/pwa-types.ts` is the canonical type-only DTO definition for
02_pseudocode routes. Runtime values still require strict parsing, cookies,
current actor authorization, origin checks and bounded request bodies.
An installation without preferences has `preference_version: 0` and
`preferences: null`; saved preferences start at version1. A bootstrap request
never creates implicit lunch/dinner or quota-display consent.

`PwaPushPayload` is closed and bounded at runtime, with optional Free remaining
only after explicit choice and a current read-only canonical budget snapshot.
The worker and preview must share one code-owned Russian formatter; a payload
cannot provide display text, a URL, identity, food or authorization.

## Source ownership and reserved seams

- R1 owns new install/public-worker/notification protocol files and derived
  apple-touch icon. It does not edit layout/settings/middleware/common manifests.
- R2 owns new PWA API/state/config modules, DB modules, migration021 and tests.
  It does not edit auth/erasure/server/bootstrap/index barrels/common manifests.
- Payments P1 owns migration022 and new payments-readiness DB modules. No PWA
  worker may change these files or existing financial writers.
- Root owns shared DTO exports, final config/env/barrels, integration and the
  actual identity hook after R2. Subsequent units receive frozen concrete ports.

Current migration inventory ends020. Existing email registration remains
proof-first with sending disabled; inactive-session recovery009051d and Caddy
upstream no-referrer preservation11b5df7 must survive integration. Existing
lifetime Free10 and partner rates/ledger history remain authoritative.

All PWA budget reads share the admission transaction DbClient; take the budget
gate first, capture clock_timestamp after locks, and never allocate/debit/reset
a budget. Real PostgreSQL small-pool and cross-actor financial-notification/FK
barriers are acceptance requirements, not assumptions of global serialization.
Public worker caching must reject every private/API/RSC/query/navigation path
before even reading CacheStorage. New public assets do not license HTML caching.

Unit dispatch uses isolated worktrees from the R0 commit, unique manifests and
fresh terminal receipts. Coordinator validates each receipt before integration.
No live provider call, permission request, subscription, deployment or device
delivery is implied by this freeze.
