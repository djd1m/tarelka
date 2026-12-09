# R4 scheduler and real sender code

This is bounded implementation evidence, not final R7 acceptance, production
activation or OS delivery proof. Base0ddbf96; canonical coordinator types from
root9462045 were consumed as local1df8d23, and the actual R3 identity integration
from rootc499963 was consumed as localf8a50da. Specification SHA256
`ebb2521d3b1ebb95b5f7207cdb6122dbbe8d843d30f35afb076c2996cfbf9579`.
Provider-auth amendment READYb9672aa is present in the frozen base.

## Root integration ports

Root alone exports `createPwaDispatchRepository` from the new DB
`packages/db/src/pwa/dispatch.ts` through the DB barrel. Existing canonical
`PwaDispatchRepository<PwaSealedSecret>` and generic claim/admission/outcome types
come from shared9462045. No schema, existing repository/barrel or common config
was edited here. The dispatch repository needs only the already-owned pool.

API `pwa/sender.ts` exports:

- `createPwaPushRuntime({config,repository})`: production factory; no transport,
  resolver, proxy or hostname override in its options. It privately copies and
  revalidates the live keypair/keyring/provider subset before any repository call.
- `runtime.runPass(batchSize=50)`: returns `{scheduled,claimed,admitted,
  transportInvocations}`. Last two are internal admissions/invocations, **not**
  physical HTTP counters or delivery claims. A concurrent call joins the same
  running pass. It schedules at most50 due candidates, leases immediately usable
  waves of at most4, and bounds queued candidates examined to50 per pass.
- `runtime.stop()`: aborts active transports and awaits the running pass. No new
  admission starts after stop; already admitted work may become unknown.
- `startPwaPushLoop(runtime,{onError,intervalMs=60000,batchSize=50})`: no timer on
  import; interval is exactly60s and batch1..50. It prevents overlapping ticks.
  `loop.stop()` clears its timer and awaits runtime/tick drain. Root should await
  this before ending the DB pool. Root's existing server cleanup timer remains
  the sole cleanup owner; no second cleanup loop is installed by R4.

The new constrained transport factory is config-only. Fixture factories in the
transport/runtime modules require an explicit trusted `nodeEnv==='test'` at
their call sites. Only tests call them. They retain production endpoint policy,
body/header guards, encryption and TLS hostname verification while dialing a
fixed loopback TLS origin. Neither live configuration nor an env hostname can
activate a fixture override. Test constructors do not independently read env;
tests pass their actual NODE_ENV, preserving the existing central env boundary.

## Persisted schedule and admission

Every relevant transaction takes the global budget gate first, then sorted
retained/current account rows NO KEY UPDATE, the session, installation,
preference/schedules, and dispatch. Candidate reads acquire no earlier row lock.
Clock_timestamp is fetched after those locks. The canonical budget/entitlement
read uses that same client and one SQL snapshot; no pool query/nested borrowing,
HTTP auth/me, diary read, allocation, repair, merge or debit occurs under the gate.

Scheduling uses existing tested IANA occurrence resolution: missing local times
are skipped and a repeated time uses its first instant. Quiet/pause suppress the
occurrence; overdue work older15minutes is skipped and the schedule advances to
a future occurrence. Uniqueness is installation/category/local date, independent
of generation/version. First admissions enforce20hours per installation/category
and at most2 distinct admissions per installation/UTC day. The daily count reads
persisted dispatch facts rather than a resettable in-memory counter.

Leases are30seconds with a monotonically increasing fence. Only expired leased
jobs can be reclaimed; sending never can. Admission rechecks actor/current
generation/version/key ID/lease fence/time and records sending plus the bounded
payload before commit. Latest explicitly selected quota uses canonical Free
semantics; paid active or canceled-future rights, missing/mismatched refs and
unknown history omit the number. Sending never updates client-seen timestamps.
Retry refreshes consent and quota/paid snapshot while preserving the original
admitted_at, its UTC day, category cooldown and fixed15minute expiry.

## External request boundary

Only `web-push.generateRequestDetails` is used for real aes128gcm/VAPID bytes;
the library's sending/retry method is never invoked. The payload is closed,
at most512 UTF8 bytes, with code-owned fields only. The original complete opaque
subscription path survives encryption/decryption and request generation.

Before DNS, hostname must belong to both the reviewed code universe and selected
subset. DNS answers must all be public IPv4/global IPv6; mixed/private/mapped/
metadata/reserved sets are refused. HTTPS pins the selected address, verifies
the original provider's TLS hostname, uses a direct nonpooled connection, and
follows no redirect or proxy. A per-transport semaphore caps concurrency at4.
One monotonic10second deadline covers slot wait, DNS, connection, headers and
body; response bodies are counted/discarded at8KiB. No response body or endpoint
is logged. TTL is bounded by the original expiry and900seconds.

Explicit429 or a proven pre-connect failure alone can retry, at most3 attempts,
within the original expiry and with minimum60second delay. Reset,5xx, timeout,
truncation or uncertain handoff become delivery_unknown and are not resent.
404/410 and401/403 retire only the still-matching installation generation.
A403 for one endpoint never sets a global circuit; invalid local configuration
still refuses all admissions. Completion after erasure/rebind cannot recreate
state, replace a new generation or grant anything.

## Actual bounded verification

All data/keys/accounts are synthetic. PostgreSQL uses the separate
`n4-test-pwa-sender-20261209`, loopback32783/n4_test. TLS fixtures use ephemeral
loopback ports and their own certificate with the reviewed provider name.
They contact no browser-vendor endpoint or DNS service. Physical HTTP counters
are the local server's observed request list, never the runtime statistics.

| Check | Observed result |
|---|---|
| Full unit suite before final bounded candidate-loop cleanup |104 files,981 passed +2 existing real-FDC skips, exit0 |
| Focused sender unit cases |7 passed: DST/quiet, actual encrypted payload decryption, closed payload, DNS rules, local config/fixture guard, disabled and four-capacity waves |
| Real PostgreSQL dispatcher cases |13 passed: concurrent unique schedule/claim/admit, canonical readonly quota, paid/mismatched refs, separate cooldown/daily cap, suppressed/no-catch-up, max1 pool, observed lock wait/post-lock expiry, revoke-first, immutable retry, no sending reclaim, stale lease fence, scoped auth response, max3 attempts |
| Real sender with R3 identity and TLS |7 passed: actual HTTP logout/erase-first→0requests; admission-first common account switch→one decryptable consented snapshot;403 installationA then another pass sendsB; late403 preserves replacement; actual logout completes during withheld response; actual429 bounded3 and reset never resent |
| Actual constrained TLS transport |8 passed: pin/hostname/path/ciphertext, statuses201..500/no redirect, private/mixed DNS refusal, certificate mismatch0HTTP, response cap/reset, body deadline10.0s, DNS deadline10.0s/no late HTTP, concurrency4/abort |
| Seeded guard controls |Removing public-IP guard, increasing response cap, or dropping the lease-fence comparison separately causes the corresponding actual runtime/TLS/PG assertion to fail; source restored byte-for-byte and each case green |
| Final source checks |Focused7unit/typecheck/scopedlint exit0; shared/DB/API builds exit0; combined final3integration files28tests exit0 |
| Mechanical documentation/tooling |Immutable p-replicator traceability20/20, report-revision and criterion-scenarios all PASS; OpenSpec strict exit0; dz project skill layout static check exit0 |

The prior-UTC-day retry test seeds historical admission metadata and asserts
immutability; it does not pretend15minutes of wall time actually crossed midnight.
Actual current-day count/cooldown and lock wait tests use the real database clock.
The request builder unit decrypts actual ciphertext using the synthetic browser
key. Lifecycle TLS tests decrypt a committed prior-consent snapshot after an
actual common account link revoked durable PWA state.

No physical S3 fixture, device installation, native permission, real provider
delivery, real email/Telegram/model/charge/refund/payout, production config or
deployment was performed. Root R7 still owns the final all-feature/browser/
financial-FK/complete release review. Reproducible private logs and mutation
results: `/var/lib/tarelka/four-features-20261209/pwa-runtime/r4-*`.
