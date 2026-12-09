# R7 installation identity correction

Coding baselineb1872dd; normative spec SHA256
`ebb2521d3b1ebb95b5f7207cdb6122dbbe8d843d30f35afb076c2996cfbf9579`.
Independent review5035697 supplied three failing real API/PostgreSQL probes.
This document records the bounded code correction, not an independent AC verdict
or deployment/delivery evidence. Root consumes a fresh unit receipt before merge
and requests a fresh independent review on the integrated revision.

## Problems and corrected authority

The seven-day n4_session can disappear while the90day installation cookie remains.
Previously session recreation/login created another device_session, leaving the
old endpoint eligible for new quota-bearing sends and trapping preferences in a
foreign-install404 recovery loop. Separate unbound bootstrap rows could also
become simultaneously active, bypassing daily limits keyed only by row ID.

`session/pwa-proof.ts` derives a hash only from the actual canonical opaque
HttpOnly n4_pwa_install cookie. No body/URL/UUID/account field grants this proof.
`lockIdentityParticipants(...,{installationHashes})` resolves the proof's old
session, its current account and retained installation snapshots before acquiring
any account/session row lock. Global budget gate remains first; accounts and
sessions remain UUID sorted FOR NO KEY UPDATE, allowing money's notification FK
KEY SHARE. This neither adds a money-writer budget lock nor creates a fingerprint.

`retireForeignPwaProof(db,hash,currentSessionId)` grants revocation ONLY for the
exact matching foreign installation. It never adopts its identity/preferences/
endpoint/budget and never broadens to other active installations on the old
session. A stale revoked A proof cannot revoke a current B sibling. It signals
an obsolete/unknown cookie so the route clears it after transaction commit and
after any newly issued n4_session cookie. A rollback emits no reset cookies.

## Actual caller coverage and order

Every createOrReuseDeviceSession call was inspected. Pool calls now open a single
global-first transaction and resolve cookie/proof participants before touching a
session. Client calls require the explicit participantsLocked contract. Existing
transaction callers resolve the expanded participants before their earlier locks.

| Actual caller | Proof/transaction handling |
|---|---|
| auth/device | New or reused session and exact foreign proof retirement commit together, then session cookie followed by obsolete installation-cookie expiry |
| email login/logout | Password KDF and active target refusal precede mutation; current/target/proof participants are resolved before row locks; link/detach and retirement commit together |
| Mini App Telegram finish | Signature/freshness outside transaction; participant resolution before existing account/session locks; replay claim before any retirement; new-account INSERT remains the documented creation exception |
| browser Telegram challenge | Origin refusal first; session creation/reuse, proof retirement and challenge creation share one transaction; failed inactive-account check rolls everything back |
| browser Telegram completion | Verified widget+nonce shape before transaction; resolve target/current/proof before challenge row update; consume single-use nonce/replay before retirement/link; failures roll back |
| pending email issuance | Mail availability/form/KDF before store; participant resolution before pending/session rows; creation is still anonymous and proof-first registration is preserved |
| registration completion | Cross-context password validation outside transaction; resolve issuing/consumer/proof participants before pending row; recheck pending/password/session snapshots, consume token, insert new account, retire/link atomically |
| existing email proof | Valid same-account token/session checks precede retirement; no identity adoption or login side effect |
| consent | Valid request shape first; consent persistence and anonymous session/proof repair share a transaction; invalid text/version rolls back retirement/session creation |

The common link still revokes same-session choices before account_id changes.
Withdraw/erase paths and their existing account-snapshot/current-session unions
remain intact. Tests retain the actual A-erasure-preserves-current-B case.

## Recovery and frequency

No wire DTO or body changes. A foreign current GET/mutation still returns404 and
never reveals old state. Explicit bootstrap with both the new valid session and
surviving opaque proof may retire exactly the old binding and issue a NEW unbound
cookie with preferences=null and version0. It does not return/adopt the old row.
This also recovers a request in flight that still sends the expired cookie after
auth/device emitted its expiry. The actual existing prepareReminderUi roundtrip
is exercised against the real API and a browser-style cookie jar; no UI change
or native permission request is needed.

The four-unbound/24hour lost-first-Set-Cookie exception remains. Opt-in under
the existing global gate locks all same-session installation rows in UUID order,
fences/revokes every other active row and cancels its queued/leased work before
activating the selected current proof. Migration023 independently enforces one
active row per device_session with a partial UNIQUE index. The migration fails
closed on unexpected duplicate active legacy data; it does not invent a winner,
rewrite admissions or erase history. Root must include023 in the release journal.

The narrow dispatch admission guard aggregates retained local-date uniqueness,
category20hour cooldown and UTC-day distinct admissions across installation rows
of the same device_session, so rotating a cookie after an admission cannot reset
frequency. Retry preserves its original admission/day as before. Different device
sessions (including Safari and Home Screen containers) remain independent even
when they belong to the same account. No cross-session tracking/schema or budget
adoption was added. Existing erasure/privacy retention remains authoritative.

Already-admitted bounded delivery may still finish. Revocation clears new work;
this fix does not promise recall of a provider/OS handoff. No admitted fact is
deleted or reparented to implement the frequency guard.

## Reproducible evidence and limitations

Scoped evidence lives in the assigned private
`pwa-runtime/r7-identity-fix-evidence` directory. Initial three independent probes
now pass. Additional real-PG/API cases cover every caller above, simultaneous
same-session opt-in and direct SQL constraint enforcement, replacement after two
admissions, cross-date category cooldown, independent sessions, exact-proof
scope, rejected credentials/replay/token/consent, a late trigger-induced rollback,
and the real prepare flow. New foreign-proof money/identity FK barriers force
both lock orders and check actual completion, old A unchanged ownership, new B
link and exact endpoint retirement. Existing root lifecycle/FK cases are retained.

Actual Node22 author checks: full unit108files1013passed with2existing FDC-dump
skips, exit0; typecheck/lint and shared/DB/API/recognizer builds exit0. The21-file
PostgreSQL regression initially had207pass/1failure: the new historical cooldown
also rechecked the current installation, changing an existing synthetic daily-cap
scenario's reason from daily_cap to cooldown. Corrected the new historical query
to cover only replacement rows; the current row retains its existing canonical
schedule cooldown. Final focused4files37tests (dispatch13, correction19,
independent probes3, foreign-proof FK2) pass exit0. The other20files passed in
the initial bundle; no claim that the initial21-file command returned0. Typecheck,
lint and DB build were rerun after the bounded SQL/test correction and pass.
No additional full rebuild or broad test repeat followed those green checks.

Removing exact-proof retirement makes the direct valid B-login privacy test fail.
Restoring only the old per-installation cap makes replacement-after-admission
fail. Both probes return exit1, restore exact original SHA and are followed by
green checks. Commands/counts/final commit are recorded in the terminal receipt.
The legacy R2 foreign-bootstrap404 expectation is updated to require new-unbound
recovery plus no preference inheritance; foreign reads still require404.

No production database/config, physical iPhone, native push permission, provider
request, real email, charge, refund or payout is used. Physical storage and final
combined financial-code integration remain root's separate release/review scope.
