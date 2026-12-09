# Account, calendar and partner release — 2026-12-09

Published to https://тарелка.site/ on2026-12-09. Application image source:
`009051d752ee21666a36e7ea85e60bb3e4419e60`; proxy-policy correction: `11b5df7`.
The three application images use tag `account-calendar-20261209-009051d7`.
Subsequent documentation/test commits do not change their application bytes.

## Result

Settings now uses the compact approved paper palette, grouped rows, one role-aware cabinet entry,
accessible44px controls and native confirmation dialogs. Credential errors persist across background
refresh; privacy operations cannot label another actor, including two Telegram accounts with the
same visible flags. Checked logout supports anonymous continuation after accepted erasure and reload.
The API exposes only an optional inactive-binding recovery boolean, with no identity/status disclosure;
a nominal guest still requiring recovery is not announced as usable anonymous state.

The diary date control opens an accessible monthly calendar. A subtle point marks owned successful
recognitions with photo metadata by Moscow creation day. The selected day and today remain distinct;
S3 photo expiry does not remove a historical mark. Account linking/logout/switching refreshes ownership
without exposing the previous account's dates. There is no monthly bucket enumeration or signed URL.

The partner cabinet exposes actual own referral links, complete ledger totals and bounded history.
New accepted referral visits and first actual recognition events are deduplicated prospectively.
First-paid attribution is fixed at account level, with explicit unresolved legacy history; no historical
commission is invented. Selected report periods survive focus/visibility/actor refresh and stale replies.
Existing rates, payouts, prices and subscription limits are unchanged.

New email registration is mandatory-proof: issuance creates only a pending challenge, then explicit
proof creates/links the account and transfers the existing diary/budget once. Opening in another
anonymous browser requires the registration password. Existing email/Telegram login and anonymous use
remain available. Native nonce bootstrap strips the fragment before framework/Telegram execution;
confirmation pages have a dedicated document shell and no Telegram autologin.

**Real sending is disabled because the owner has not configured a Resend sending domain.** The live
API reports unavailable and rejects new registration503 before account/session/pending mutation;
the UI displays that limitation before collecting new-registration credentials. This release does not
claim successful mailbox delivery. Domain/DNS/From, a dedicated sending key and independent abuse HMAC
key are needed for activation. Real payment mode remains `fake`; PWA/push and payment-readiness plans
are separate work, with no new native permission request, actual push, charge, refund or payout.

## Verification

- Four separate p-replicator PLAN→VALIDATE→IMPLEMENT→REVIEW paths completed for the software.
  The canonical reports map12 settings,10 email,10 partner and6 calendar criteria to evidence.
  Scoped ordinary-file/hash-verified traceability, completion, report revision and scenario gates pass.
  OpenSpec strict validation passes for each change; dz static project-skill checks pass.
  Historical project-wide report/completion debt remains unwaived.
- Root full workspace build, TypeScript, ESLint and946 unit/guard checks pass; two existing skips.
  Selected PostgreSQL/concurrency checks cover182 cases, plus7 clean-migration/role cases, the new
  inactive-binding/budget-preservation case and3 independent proof-boundary probes. Built web route/
  manifest checks pass8 cases. Initial fixture failures were repaired without weakening product limits.
- Independent email reviewer executed946 units,50 real-PG cases,24 final HTTPS browser groups and
  the author's11-group script on its preceding frozen source. The original post-erasure reload failure
  was reproduced red, fixed and independently replayed green in Chromium/WebKit. Three surfaces
  reject logout200 when fresh state still requires recovery. Physical iPhone/OS behavior is unmeasured.
- Calendar/partner/settings have their own independent source and browser evidence in their feature
  reports; a static mockup is not substituted for runtime checks.
- Actual public HTTPS smoke passes9 groups with0 page errors: API/database health, disabled registration
  without a new cookie, proof headers/native first script, support redirect, existing public shared JPEG,
  and actual mobile375px Settings/proof pages in Chromium and WebKit. It uses no real user's login/data.
  A transient DNS lookup error was followed by successful normal resolution; authoritative and public
  resolvers returned81.29.144.20. No resolver/TLS bypass was introduced.

The first public check caught the edge proxy overwriting upstream `no-referrer`. The mounted Caddy
configuration now sets a default only, preserving stricter application policy; actual validation,
graceful reload and public response checks pass. This uses the documented
[default-header operation](https://caddyserver.com/docs/caddyfile/directives/header).
Application CSP remains authoritative and unchanged. Proxy image `legal-20261202` is unchanged;
the separately versioned bind-mounted configuration is the deployed correction.

## Deployment and recovery

Images were built from clean Git archives, excluding user work and private configuration. API/worker
were quiesced; a private database dump and configuration backups were created before additive
migrations018/019/020. The journal reached20; ledger count/sum remained unchanged. API and web health
checks pass; the recognizer process runs. Private release artifacts, checks and backups are under
`/var/lib/tarelka/four-features-20261209/release/` and are not published.

Do not roll back to registration-before-proof. A failed forward rollout stops the API rather than
restoring that older registration boundary; retain additive schema, trial usage and financial locks.
This release required no database restore or application rollback. The deployment script is a one-run
baseline17→20 procedure and must not be rerun against the deployed journal20 state.
Real-store physical erasure, live Telegram authorization, mailbox receipt, real payments and a physical
iPhone were not newly established by these checks. Existing Cloud.ru storage configuration is retained;
the known public shared JPEG is readable after rollout.
