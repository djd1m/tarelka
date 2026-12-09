# R2 state/API implementation ports

Source baseline2654344; normative spec SHA256
`f6afee6923f5d46c2cbef5c28bb6d7c81a6270e9b44ed34d156e4b840e28c5f6`.
This document defines the R2 integration seam; it does not assert final R3/R4/R6
integration, review, deployment, actual browser consent or delivery.

## Root wiring

Root re-exports `packages/db/src/pwa/index.ts` through the existing DB barrel.
`createPwaRepository(pool, {sealSecret})` implements the structural
`PwaRouteRepository` accepted by
`registerPwaRoutes(app,{repository,config,appOrigin,ipKeyOf})` in API pwa/routes.ts.
`sealSecret` is `(subscription,installationId,generation)=>PwaSealedSecret`;
root supplies `sealPushSecret(liveConfig,...)`. Disabled mode never invokes it
because opt-in is rejected before repository persistence. Existing global API
rate limiter stays before PWA routes. Root calls `registerPwaPrivacy(app)` before
that global limiter to cover its early429, including route aliases resolved by
Fastify. Existing cookie plugin is required. PWA plugin adds stricter limits
before body parsing. Logger must remain the existing safe code-owned route
logger; no body/cookie/header/endpoint logging is added by R2.

`buildPushConfig(env)` takes an explicit string/undefined record. Only root's
existing shared env boundary reads process.env. Absent mode means disabled;
empty/unknown mode refuses. Live validates matching P-256 VAPID pair, identifiers,
subject, 1..8 data keys and nonempty subset of the three code-owned providers.
No test/local endpoint bypass exists. `validatePushEndpoint`, `validateP256` and
`decodeBase64Url` are pure pre-DNS guards reusable by R4. `openPushSecret` returns
unknown; sender must revalidate the tuple and current endpoint policy.

## Identity and lock ports

All repository operations use a single transaction/client and global budget gate
FIRST. Current account uses FOR NO KEY UPDATE, then session FOR NO KEY UPDATE,
then installation FOR UPDATE, preference/schedule/dispatch/receipts. Actor hints
are checked again under those locks, inactive account gives409. This is the
repository ordering, not a claim that existing auth callers are already aligned.

- `revokePwaForIdentity(db,{sessionIds?:readonly string[],accountIds?:readonly
  string[],reason?:'revoked'|'erased'}) => Promise<number>` resolves union of
  device-session ownership and retained account snapshot and locks installations
  UUID ascending. Caller already holds the global gate and all resolved account
  and session participant locks. R3 must not take these after its existing
  incompatible row locks. It must not pass UUIDs from an unverified HTTP body.
- `revokePwaInstallations(db,ids,reason)` is a low-level port with the SAME caller
  lock contract. It increments generation, wipes secret/digest/key metadata,
  disables schedules/preferences, cancels queued/leased and purges receipts in
  the caller transaction. A previously admitted sending record is not resent.
  Allowed reason is revoked/subscription_expired/provider_gone/provider_auth/erased.
- `erasePwaForAccount(db,accountId,batch=100)` deletes at most100 installation
  rows and cascades children, selecting either retained account snapshot OR
  sessions currently bound to this account. Caller holds erasure locks and
  repeats until zero before final erased commit. No30day delay or SET NULL.
- `cleanupPwaState(pool,batch=100)` is an independent bounded minute-loop port,
  NOT installed by R2. It revokes expired/90day-idle active rows, purges24hour
  unbound/30day revoked rows, expires receipts and jobs, marks expired sending
  unknown and purges30day terminal jobs. Each candidate rechecks after lock.

Re-opt-in from active or revoked fences generation; only revoked additionally
requires confirm_rebind. This prevents a late result for an old endpoint from
revoking a replacement at the same generation. Initial unbound generation1 is
retained for its first opt-in. Actual nullable browser expiration remains null
in storage and is bounded by the independent last_client_seen_at90day rule;
push sends never update client_seen. A GET arriving after idle expiry returns
revoked rather than extending it first. No canonical budget is created/read/
debited by these state APIs; quota snapshot belongs to R4's same-client admission.

## Schema and R4 use

Migration021 introduces pwa_installation/preference/schedule/dispatch/
mutation_receipt. R4 uses exactly02 field/enums; generation/version bigint values
must be checked safe integers before JSON. `subscription_expires_at` can be NULL
for browser null expiry, never infinite retention. `pwa_schedule.last_admitted_at`
is preserved during preferences edits/rebind, and dispatch local-date uniqueness
does not contain generation/version. Generation/version snapshots invalidate
queued work; retry must preserve original admitted_at and expires_at. R4 owns
dispatch admission and canonical budget read, not these API mutation receipts.

No existing barrel/auth/erasure/server/bootstrap/config/compose file is edited
by this unit. Full integrated migration inventory/role tests must include the
new five tables; their existing closed inventory fixture needs root integration.
